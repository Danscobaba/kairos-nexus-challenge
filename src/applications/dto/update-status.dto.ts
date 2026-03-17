import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ApplicationStatus } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUrl, ValidateIf } from 'class-validator';

type JsonObject = {
  [key: string]: string | number | boolean | null | JsonObject | JsonObject[];
};

export class UpdateStatusDto {
  @ApiProperty({
    enum: ApplicationStatus,
    example: ApplicationStatus.INTERVIEWING,
    description: 'Target status to transition the application into.',
  })
  @IsEnum(ApplicationStatus)
  @IsNotEmpty()
  status: ApplicationStatus;

  @ApiPropertyOptional({
    example: 'https://contracts.example.com/offer-12345.pdf',
    description: 'Required when transitioning to CONTRACTED.',
  })
  @ValidateIf((o) => o.status === ApplicationStatus.CONTRACTED)
  @IsUrl({}, { message: 'contractUrl must be a valid URL when status is CONTRACTED.' })
  @IsNotEmpty({ message: 'contractUrl is required when transitioning to CONTRACTED.' })
  contractUrl?: string;

  @ApiPropertyOptional({
    description: 'Optional metadata attached to this audit log entry.',
    example: { interviewDate: '2024-05-01', interviewer: 'Jane Smith' },
  })
  @IsOptional()
  metadata?: JsonObject;
}

export class CreateApplicationDto {
  @ApiProperty({ example: 'Senior Full Stack Engineer' })
  @IsString()
  @IsNotEmpty()
  jobTitle: string;

  @ApiProperty({ example: 'TechCorp Ltd' })
  @IsString()
  @IsNotEmpty()
  companyName: string;

  @ApiProperty({ description: 'Applicant user ID.', example: 'clxxxxxx' })
  @IsString()
  @IsNotEmpty()
  applicantId: string;

  @ApiPropertyOptional()
  @IsOptional()
  metadata?: JsonObject;
}
