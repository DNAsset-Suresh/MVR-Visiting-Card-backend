import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Returns true when outbound SMTP credentials are configured.
 */
export function isEmailConfigured() {
  return Boolean((env.smtp.host || env.smtp.service) && env.smtp.user && env.smtp.pass);
}

/**
 * Sends an administrator password reset email using configured SMTP credentials.
 */
export async function sendPasswordResetEmail({ to, name, resetUrl }) {
  const safeName = escapeHtml(name || 'Administrator');
  const transportConfig = env.smtp.service
    ? {
        service: env.smtp.service,
        auth: {
          user: env.smtp.user,
          pass: env.smtp.pass,
        },
      }
    : {
        host: env.smtp.host,
        port: env.smtp.port,
        secure: env.smtp.secure,
        auth: {
          user: env.smtp.user,
          pass: env.smtp.pass,
        },
      };

  const transporter = nodemailer.createTransport(transportConfig);

  await transporter.sendMail({
    from: env.smtp.from || env.smtp.user,
    to,
    subject: 'CardVault AI — Reset Your Administrator Password',
    text: [
      `Hello ${name || 'Administrator'},`,
      '',
      'A password reset was requested for your CardVault AI administrator account.',
      'Open the link below within 15 minutes to set a new password:',
      resetUrl,
      '',
      'If you did not request this reset, you can safely ignore this email.',
    ].join('\n'),
    html: `
      <div style="font-family: Arial, sans-serif; color: #101C42; line-height: 1.6; max-width: 540px;">
        <h2 style="margin-bottom: 12px;">CardVault AI Password Reset</h2>
        <p>Hello ${safeName},</p>
        <p>A password reset was requested for your CardVault AI administrator account.</p>
        <p style="margin: 22px 0;">
          <a href="${resetUrl}" style="background: #145BFF; color: #FFFFFF; padding: 11px 20px; border-radius: 8px; text-decoration: none; font-weight: 600;">
            Reset Password
          </a>
        </p>
        <p style="font-size: 13px; color: #66738F;">
          This link expires in 15 minutes. If the button does not work, copy and paste this URL:<br/>
          <a href="${resetUrl}">${resetUrl}</a>
        </p>
        <p style="font-size: 13px; color: #66738F;">
          If you did not request this reset, you can safely ignore this email.
        </p>
      </div>
    `,
  });
}
