import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { EmailService, ContractedEmailPayload } from './email.service';

jest.mock('resend', () => {
  return {
    Resend: jest.fn().mockImplementation(() => ({
      emails: {
        send: jest.fn(),
      },
    })),
  };
});

const buildPayload = (overrides: Partial<ContractedEmailPayload> = {}): ContractedEmailPayload => ({
  applicantEmail: 'john@example.com',
  applicantName: 'John Doe',
  jobTitle: 'Senior Full Stack Engineer',
  companyName: 'TechCorp',
  contractUrl: 'https://contracts.techcorp.com/offer-001.pdf',
  applicationId: 'app-001',
  ...overrides,
});

describe('EmailService', () => {
  let service: EmailService;
  let resendSendMock: jest.Mock;

  const mockConfigGet = (key: string) => {
    const config: Record<string, any> = {
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'notifications@kairosnexus.com',
      EMAIL_MAX_RETRIES: 3,
      EMAIL_RETRY_DELAY_MS: 10, // fast for tests
    };
    return config[key] ?? null;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmailService,
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockImplementation(mockConfigGet) },
        },
      ],
    }).compile();

    service = module.get<EmailService>(EmailService);

    const mockedResend = Resend as unknown as jest.Mock;
    const instance = mockedResend.mock.results[mockedResend.mock.results.length - 1].value as any;
    resendSendMock = instance.emails.send;
  });

  afterEach(() => jest.clearAllMocks());

  describe('sendContractedNotification()', () => {
    it('sends email on first attempt and returns success', async () => {
      resendSendMock.mockResolvedValueOnce({ data: { id: 'email-msg-001' } });

      const result = await service.sendContractedNotification(buildPayload());

      expect(resendSendMock).toHaveBeenCalledTimes(1);
      expect(resendSendMock).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ['john@example.com'],
          subject: expect.stringContaining('Senior Full Stack Engineer'),
        }),
      );
      expect(result.success).toBe(true);
      expect(result.messageId).toBe('email-msg-001');
      expect(result.attempts).toBe(1);
    });

    it('includes HTML and plain-text content in email', async () => {
      resendSendMock.mockResolvedValueOnce({ data: { id: 'email-002' } });

      await service.sendContractedNotification(buildPayload());

      const callArgs = resendSendMock.mock.calls[0][0];
      expect(callArgs.html).toBeDefined();
      expect(callArgs.text).toBeDefined();
      expect(callArgs.html).toContain('John Doe');
      expect(callArgs.html).toContain('https://contracts.techcorp.com/offer-001.pdf');
      expect(callArgs.text).toContain('TechCorp');
    });

    it('uses the configured FROM address', async () => {
      resendSendMock.mockResolvedValueOnce({ data: { id: 'email-003' } });

      await service.sendContractedNotification(buildPayload());

      const callArgs = resendSendMock.mock.calls[0][0];
      expect(callArgs.from).toBe('notifications@kairosnexus.com');
    });

    it('retries on failure and succeeds on 2nd attempt', async () => {
      resendSendMock
        .mockRejectedValueOnce(new Error('Timeout'))
        .mockResolvedValueOnce({ data: { id: 'email-retry-001' } });

      const result = await service.sendContractedNotification(buildPayload());

      expect(resendSendMock).toHaveBeenCalledTimes(2);
      expect(result.success).toBe(true);
      expect(result.attempts).toBe(2);
    });

    it('retries on failure and succeeds on 3rd attempt', async () => {
      resendSendMock
        .mockRejectedValueOnce(new Error('DNS error'))
        .mockRejectedValueOnce(new Error('Connection reset'))
        .mockResolvedValueOnce({ data: { id: 'email-retry-003' } });

      const result = await service.sendContractedNotification(buildPayload());

      expect(resendSendMock).toHaveBeenCalledTimes(3);
      expect(result.success).toBe(true);
      expect(result.attempts).toBe(3);
    });

    it('returns failure result after exhausting all retries', async () => {
      resendSendMock.mockRejectedValue(new Error('SMTP unreachable'));

      const result = await service.sendContractedNotification(buildPayload());

      expect(resendSendMock).toHaveBeenCalledTimes(3); // maxRetries = 3
      expect(result.success).toBe(false);
      expect(result.attempts).toBe(3);
      expect(result.error).toBe('SMTP unreachable');
    });

    it('does not throw when all retries are exhausted', async () => {
      resendSendMock.mockRejectedValue(new Error('Permanent failure'));

      await expect(service.sendContractedNotification(buildPayload())).resolves.toEqual(
        expect.objectContaining({ success: false }),
      );
    });

    it('includes applicationId in email subject or body', async () => {
      resendSendMock.mockResolvedValueOnce({ data: { id: 'email-004' } });

      await service.sendContractedNotification(buildPayload({ applicationId: 'app-XYZ-999' }));

      const callArgs = resendSendMock.mock.calls[0][0];
      const bodyContainsId =
        (callArgs.html as string).includes('app-XYZ-999') ||
        (callArgs.text as string).includes('app-XYZ-999');
      expect(bodyContainsId).toBe(true);
    });
  });
});
