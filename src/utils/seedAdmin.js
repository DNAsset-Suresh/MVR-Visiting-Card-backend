import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { syncAdminFromEnv } from '../services/authService.js';
import { logger } from '../config/logger.js';

async function runSeed() {
  await connectDatabase();
  const { admin, action } = await syncAdminFromEnv();
  logger.info(`Administrator account ${action} from environment config`, {
    email: admin.email,
    role: admin.role,
  });
  await disconnectDatabase();
}

runSeed().catch((err) => {
  logger.error('Seed failed', { error: err.message });
  process.exit(1);
});
