import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

function getRetentionDate() {
  const days = Number.isFinite(env.imageRetentionDays) ? env.imageRetentionDays : 365;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function resolveSafeLocalPath(storageKey) {
  const base = path.resolve(env.localStoragePath);
  const resolved = path.resolve(base, storageKey);
  if (!resolved.startsWith(base + path.sep) && resolved !== base) {
    throw new ApiError(400, 'Invalid storage key path');
  }
  return resolved;
}

function getS3Client() {
  if (!env.aws.region || !env.storageBucket) {
    throw new ApiError(500, 'AWS S3 storage is not properly configured');
  }
  return new S3Client({
    region: env.aws.region,
    ...(env.aws.accessKeyId && env.aws.secretAccessKey
      ? {
          credentials: {
            accessKeyId: env.aws.accessKeyId,
            secretAccessKey: env.aws.secretAccessKey,
          },
        }
      : {}),
  });
}

function configureCloudinary() {
  if (!env.cloudinary.cloudName || !env.cloudinary.apiKey || !env.cloudinary.apiSecret) {
    throw new ApiError(500, 'Cloudinary storage is not properly configured');
  }
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

export async function saveImageBuffer({ buffer, mimeType, extension, side = 'front', originalName = '' }) {
  const dateFolder = new Date().toISOString().slice(0, 10);
  const uniqueId = crypto.randomUUID();
  const safeExt = extension || '.jpg';
  const storageKey = `${dateFolder}/${uniqueId}-${side}${safeExt}`;
  const provider = env.storageProvider;

  if (provider === 'local') {
    const targetPath = resolveSafeLocalPath(storageKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);
  } else if (provider === 's3') {
    const s3 = getS3Client();
    await s3.send(
      new PutObjectCommand({
        Bucket: env.storageBucket,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType,
      })
    );
  } else if (provider === 'cloudinary') {
    configureCloudinary();
    const publicId = `visiting-cards/${dateFolder}/${uniqueId}-${side}`;
    await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: mimeType === 'application/pdf' ? 'raw' : 'image',
          type: 'authenticated',
        },
        (error, result) => {
          if (error) return reject(error);
          return resolve(result);
        }
      );
      stream.end(buffer);
    });
  } else {
    throw new ApiError(500, `Unsupported storage provider: ${provider}`);
  }

  return {
    side,
    storageKey: provider === 'cloudinary' ? `visiting-cards/${dateFolder}/${uniqueId}-${side}` : storageKey,
    provider,
    mimeType,
    size: buffer.length,
    originalName,
    uploadedAt: new Date(),
    retentionExpiresAt: getRetentionDate(),
  };
}

export async function readImageBuffer(imageRef) {
  if (!imageRef || !imageRef.storageKey) {
    throw new ApiError(404, 'Image reference not found');
  }

  const provider = imageRef.provider || env.storageProvider;

  if (provider === 'local') {
    const filePath = resolveSafeLocalPath(imageRef.storageKey);
    try {
      return await fs.readFile(filePath);
    } catch {
      throw new ApiError(404, 'Stored image file could not be found on disk');
    }
  }

  if (provider === 's3') {
    const s3 = getS3Client();
    const res = await s3.send(
      new GetObjectCommand({
        Bucket: env.storageBucket,
        Key: imageRef.storageKey,
      })
    );
    const chunks = [];
    for await (const chunk of res.Body) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  if (provider === 'cloudinary') {
    configureCloudinary();
    const signedUrl = cloudinary.url(imageRef.storageKey, {
      type: 'authenticated',
      sign_url: true,
      secure: true,
    });
    const response = await fetch(signedUrl);
    if (!response.ok) {
      throw new ApiError(404, 'Failed to fetch image from Cloudinary');
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  throw new ApiError(500, `Unsupported storage provider: ${provider}`);
}

export async function deleteStoredImage(imageRef) {
  if (!imageRef || !imageRef.storageKey) return;
  const provider = imageRef.provider || env.storageProvider;

  try {
    if (provider === 'local') {
      const filePath = resolveSafeLocalPath(imageRef.storageKey);
      await fs.unlink(filePath).catch(() => {});
    } else if (provider === 's3') {
      const s3 = getS3Client();
      await s3.send(
        new DeleteObjectCommand({
          Bucket: env.storageBucket,
          Key: imageRef.storageKey,
        })
      );
    } else if (provider === 'cloudinary') {
      configureCloudinary();
      await cloudinary.uploader.destroy(imageRef.storageKey, { type: 'authenticated' });
    }
  } catch {
    // Best-effort cleanup so DB delete isn't blocked by missing storage blob
  }
}
