import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { env } from '../src/config/env.js';

let mongodMemory;
let mongodChild;
let tempUploadDir;
let tempDbDir;
let usingSharedLocalMongo = false;

const SYSTEM_MONGOD = 'C:\\Program Files\\MongoDB\\Server\\9.0\\bin\\mongod.exe';

function checkPortOpen(port, host = '127.0.0.1', timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const finish = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function waitForPort(port, child, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    let done = false;

    const onExit = (code) => {
      if (!done) {
        done = true;
        reject(new Error(`mongod exited early with code ${code}`));
      }
    };
    child.once('exit', onExit);

    const probe = () => {
      if (done) return;
      const socket = net.createConnection({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        done = true;
        child.off('exit', onExit);
        socket.end();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          done = true;
          child.off('exit', onExit);
          reject(new Error('Timed out waiting for mongod port'));
        } else {
          setTimeout(probe, 100);
        }
      });
    };

    probe();
  });
}

async function startLocalMongod(binaryPath) {
  const port = await getFreePort();
  tempDbDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vcm-test-db-'));
  const logFile = path.join(tempDbDir, 'mongod.log');

  const child = spawn(
    binaryPath,
    [
      '--dbpath',
      tempDbDir,
      '--port',
      String(port),
      '--bind_ip',
      '127.0.0.1',
      '--wiredTigerCacheSizeGB',
      '0.25',
      '--setParameter',
      'diagnosticDataCollectionEnabled=false',
      '--logpath',
      logFile,
    ],
    { stdio: 'ignore', windowsHide: true }
  );
  mongodChild = child;

  await waitForPort(port, child, 15000);
  return `mongodb://127.0.0.1:${port}/vcm_test`;
}

export async function setupTestDatabase() {
  process.env.NODE_ENV = 'test';
  tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vcm-test-uploads-'));
  env.localStoragePath = tempUploadDir;
  env.storageProvider = 'local';

  let uri;
  const localServiceRunning = await checkPortOpen(27017);

  if (localServiceRunning) {
    usingSharedLocalMongo = true;
    const uniqueDb = `vcm_test_${process.pid}_${Date.now()}`;
    uri = `mongodb://127.0.0.1:27017/${uniqueDb}`;
  } else {
    usingSharedLocalMongo = false;
    let hasSystemBinary = false;
    try {
      await fs.access(SYSTEM_MONGOD);
      hasSystemBinary = true;
    } catch {
      hasSystemBinary = false;
    }

    if (hasSystemBinary) {
      uri = await startLocalMongod(SYSTEM_MONGOD);
    } else {
      mongodMemory = await MongoMemoryServer.create();
      uri = mongodMemory.getUri();
    }
  }

  await mongoose.connect(uri);
}

export async function clearTestDatabase() {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}

export async function teardownTestDatabase() {
  if (usingSharedLocalMongo && mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
  }
  if (mongodChild && mongoose.connection.readyState === 1) {
    await mongoose.connection.db.admin().command({ shutdown: 1 }).catch(() => {});
  }
  await mongoose.disconnect().catch(() => {});

  if (mongodChild) {
    await new Promise((resolve) => {
      if (mongodChild.exitCode !== null) return resolve();
      mongodChild.once('exit', resolve);
      setTimeout(() => {
        mongodChild?.kill();
        resolve();
      }, 2000);
    });
    mongodChild = null;
  }
  if (mongodMemory) {
    await mongodMemory.stop();
    mongodMemory = null;
  }
  if (tempDbDir) {
    await fs.rm(tempDbDir, { recursive: true, force: true }).catch(() => {});
    tempDbDir = null;
  }
  if (tempUploadDir) {
    await fs.rm(tempUploadDir, { recursive: true, force: true }).catch(() => {});
    tempUploadDir = null;
  }
}

export function createSamplePngBuffer() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
}

export function createSampleJpegBuffer() {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00,
    0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xd9,
  ]);
}
