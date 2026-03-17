import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { ApplicationsService } from './applications.service';
import { UpdateStatusDto, CreateApplicationDto } from './dto/update-status.dto';
import { TransitionRoleGuard } from './guards/transition-role.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@ApiTags('Applications')
@ApiBearerAuth()
@Controller('applications')
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  // ─── POST /api/applications ──────────────────────────────────────────────

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a new job application',
    description: 'Creates an application with APPLIED status and writes the first audit entry.',
  })
  @ApiBody({ type: CreateApplicationDto })
  @ApiResponse({ status: 201, description: 'Application created.' })
  @ApiResponse({ status: 400, description: 'Validation error.' })
  @ApiResponse({ status: 401, description: 'Unauthorized — Bearer token required.' })
  @ApiResponse({ status: 404, description: 'Applicant not found.' })
  createApplication(@Body() dto: CreateApplicationDto, @CurrentUser() user: any) {
    return this.applicationsService.createApplication(dto, user);
  }

  // ─── GET /api/applications/:id ───────────────────────────────────────────

  @Get(':id')
  @ApiOperation({ summary: 'Get an application by ID' })
  @ApiParam({ name: 'id', description: 'Application CUID' })
  @ApiResponse({ status: 200, description: 'Application found.' })
  @ApiResponse({ status: 404, description: 'Application not found.' })
  getApplication(@Param('id') id: string) {
    return this.applicationsService.findById(id);
  }

  // ─── PATCH /api/applications/:id/status ─────────────────────────────────

  @Patch(':id/status')
  @UseGuards(TransitionRoleGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Transition application status',
    description: `
State machine transitions:
\`\`\`
APPLIED ──► INTERVIEWING ──► CONTRACTED ──► COMPLETED
  └─────────────┴─────────────────┴──────────► CLOSED
\`\`\`

**Role restrictions:**
- Only **COMPANY** or **ADMIN** can set \`INTERVIEWING\` or \`CONTRACTED\`.
- \`contractUrl\` is **required** when transitioning to \`CONTRACTED\`.

Every transition is written atomically with a \`StatusHistory\` audit entry.
    `.trim(),
  })
  @ApiParam({ name: 'id', description: 'Application CUID' })
  @ApiBody({ type: UpdateStatusDto })
  @ApiResponse({ status: 200, description: 'Status transitioned successfully.' })
  @ApiResponse({ status: 400, description: 'Invalid transition or missing contractUrl.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 403, description: 'Insufficient role for this transition.' })
  @ApiResponse({ status: 404, description: 'Application not found.' })
  updateStatus(@Param('id') id: string, @Body() dto: UpdateStatusDto, @CurrentUser() user: any) {
    return this.applicationsService.transitionStatus(id, dto, user);
  }

  // ─── GET /api/applications/:id/history ──────────────────────────────────

  @Get(':id/history')
  @ApiOperation({
    summary: 'Get full audit log for an application',
    description: 'Returns every status change with actor, timestamp, and metadata.',
  })
  @ApiParam({ name: 'id', description: 'Application CUID' })
  @ApiResponse({
    status: 200,
    description: 'Audit history returned.',
    schema: {
      example: {
        application: { id: 'cl...', jobTitle: 'Senior Engineer', status: 'INTERVIEWING' },
        totalEntries: 2,
        history: [
          {
            id: 'cl...',
            previousStatus: null,
            newStatus: 'APPLIED',
            changedBy: { id: 'cl...', name: 'Alice Johnson', role: 'APPLICANT' },
            createdAt: '2024-01-01T00:00:00.000Z',
          },
        ],
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Application not found.' })
  getHistory(@Param('id') id: string) {
    return this.applicationsService.getHistory(id);
  }
}
