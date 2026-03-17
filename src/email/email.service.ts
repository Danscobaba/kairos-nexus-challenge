import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export interface ContractedEmailPayload {
  applicantEmail: string;
  applicantName: string;
  jobTitle: string;
  companyName: string;
  contractUrl: string;
  applicationId: string;
}

export interface EmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
  attempts: number;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly resend: Resend;
  private readonly from: string;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    this.from = this.config.get<string>('EMAIL_FROM', 'notifications@kairosnexus.com');
    this.maxRetries = this.config.get<number>('EMAIL_MAX_RETRIES', 3);
    this.retryDelayMs = this.config.get<number>('EMAIL_RETRY_DELAY_MS', 1000);

    this.resend = new Resend(apiKey);
  }

  /**
   * Sends a "Contract Issued" notification email to the applicant.
   * Implements exponential back-off retry logic up to maxRetries attempts.
   */
  async sendContractedNotification(payload: ContractedEmailPayload): Promise<EmailResult> {
    const { applicantEmail, applicantName, jobTitle, companyName, contractUrl, applicationId } =
      payload;

    this.logger.log(
      `Sending CONTRACTED notification → ${applicantEmail} (application: ${applicationId})`,
    );

    let lastError: string | undefined;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const result = await this.resend.emails.send({
          from: this.from,
          to: [applicantEmail],
          subject: `🎉 Offer Letter Ready — ${jobTitle} at ${companyName}`,
          html: this.buildContractedEmailHtml({
            applicantName,
            jobTitle,
            companyName,
            contractUrl,
            applicationId,
          }),
          text: this.buildContractedEmailText({
            applicantName,
            jobTitle,
            companyName,
            contractUrl,
            applicationId,
          }),
        });

        this.logger.log(
          `✅ Email sent successfully (attempt ${attempt}/${this.maxRetries}) — id: ${result.data?.id}`,
        );

        return {
          success: true,
          messageId: result.data?.id,
          attempts: attempt,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Email attempt ${attempt}/${this.maxRetries} failed: ${lastError}`);

        if (attempt < this.maxRetries) {
          // Exponential back-off: 1s, 2s, 4s ...
          const delay = this.retryDelayMs * Math.pow(2, attempt - 1);
          this.logger.log(`Retrying in ${delay}ms...`);
          await this.sleep(delay);
        }
      }
    }

    this.logger.error(
      `❌ All ${this.maxRetries} email attempts failed for application ${applicationId}. Last error: ${lastError}`,
    );

    // Return failure result instead of throwing — status transition already committed
    return {
      success: false,
      error: lastError,
      attempts: this.maxRetries,
    };
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  private buildContractedEmailHtml(ctx: {
    applicantName: string;
    jobTitle: string;
    companyName: string;
    contractUrl: string;
    applicationId: string;
  }): string {
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Your Offer Letter</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f4f4f5; margin: 0; padding: 0; }
    .wrapper { max-width: 600px; margin: 40px auto; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,.08); }
    .header { background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%); padding: 40px 48px; }
    .header h1 { color: #fff; margin: 0; font-size: 26px; font-weight: 700; }
    .header p { color: #a5b4fc; margin: 8px 0 0; font-size: 14px; }
    .body { padding: 40px 48px; }
    .body p { color: #374151; font-size: 16px; line-height: 1.7; margin: 0 0 16px; }
    .highlight { background: #f0fdf4; border-left: 4px solid #22c55e; padding: 16px 20px; border-radius: 0 8px 8px 0; margin: 24px 0; }
    .highlight strong { color: #166534; font-size: 15px; }
    .cta { display: inline-block; background: #4f46e5; color: #fff !important; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px; margin: 8px 0 24px; }
    .meta { color: #9ca3af; font-size: 12px; margin-top: 32px; padding-top: 24px; border-top: 1px solid #e5e7eb; }
    .footer { background: #f9fafb; padding: 24px 48px; }
    .footer p { color: #9ca3af; font-size: 12px; margin: 0; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <h1>🎉 Congratulations, ${ctx.applicantName}!</h1>
      <p>Application #${ctx.applicationId}</p>
    </div>
    <div class="body">
      <p>We are thrilled to let you know that <strong>${ctx.companyName}</strong> has issued you an offer for the position of <strong>${ctx.jobTitle}</strong>.</p>

      <div class="highlight">
        <strong>Your contract is ready for review. Please click the button below to view and sign your offer letter.</strong>
      </div>

      <a href="${ctx.contractUrl}" class="cta">📄 View Offer Letter</a>

      <p>If the button doesn't work, copy and paste this link into your browser:</p>
      <p style="word-break:break-all; color:#4f46e5; font-size:14px;">${ctx.contractUrl}</p>

      <p>Please review the document carefully and reach out if you have any questions. We look forward to welcoming you to the team!</p>

      <p class="meta">Application ID: <code>${ctx.applicationId}</code> · Status: CONTRACTED</p>
    </div>
    <div class="footer">
      <p>This is an automated notification from Kairos Nexus. Please do not reply to this email.</p>
    </div>
  </div>
</body>
</html>`.trim();
  }

  private buildContractedEmailText(ctx: {
    applicantName: string;
    jobTitle: string;
    companyName: string;
    contractUrl: string;
    applicationId: string;
  }): string {
    return [
      `Congratulations, ${ctx.applicantName}!`,
      '',
      `${ctx.companyName} has issued you a contract offer for the role of ${ctx.jobTitle}.`,
      '',
      `View your offer letter here: ${ctx.contractUrl}`,
      '',
      `Application ID: ${ctx.applicationId}`,
      '',
      'This is an automated notification from Kairos Nexus.',
    ].join('\n');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
