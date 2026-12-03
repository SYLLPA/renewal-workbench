import { ArrayMaxSize, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, IsArray } from 'class-validator';
import { INTERVENTIONS } from './rules';
import { OWNERS } from './seed';

export class SavePlanDto {
  @IsIn(Object.values(INTERVENTIONS), { message: 'Choose an intervention.' })
  intervention: string;

  @IsIn(OWNERS, { message: 'Choose an owner from the list.' })
  owner: string;

  @IsString({ message: 'Follow-up date is required.' })
  @MaxLength(10, { message: 'Use the format YYYY-MM-DD.' })
  followUpDate: string;

  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'Keep the commitment under 300 characters.' })
  commitment?: string;
}

export class InfoRequestDto {
  @IsString({ message: 'Describe what information is missing.' })
  @MaxLength(500, { message: 'Keep it under 500 characters.' })
  missing: string;

  @IsIn(OWNERS, { message: 'Choose the account owner who will obtain the data.' })
  owner: string;

  @IsString({ message: 'Due date is required.' })
  @MaxLength(10, { message: 'Use the format YYYY-MM-DD.' })
  due: string;
}

export class MoveItemDto {
  @IsInt({ message: 'week must be a whole number from 0 to 3.' })
  @Min(0, { message: 'week must be from 0 to 3.' })
  @Max(3, { message: 'week must be from 0 to 3.' })
  week: number;
}

export class CreateTaskDto {
  @IsString({ message: 'Task title is required.' })
  @MaxLength(200, { message: 'Keep the title under 200 characters.' })
  title: string;

  @IsIn(['cs', 'owner'], { message: 'Choose who the task is assigned to.' })
  assignee: string;

  @IsString({ message: 'Due date is required.' })
  @MaxLength(10, { message: 'Use the format YYYY-MM-DD.' })
  due: string;
}

export class ToggleTaskDto {
  @IsBoolean({ message: 'done must be true or false.' })
  done: boolean;
}

export class MeetingDto {
  @IsString({ message: 'Meeting date is required.' })
  @MaxLength(10, { message: 'Use the format YYYY-MM-DD.' })
  date: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  attendees?: string;

  @IsString({ message: 'Describe what was discussed.' })
  @MaxLength(2000, { message: 'Keep the notes under 2000 characters.' })
  notes: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: 'At most 10 agreements per meeting.' })
  @IsString({ each: true })
  @MaxLength(300, { each: true, message: 'Keep each agreement under 300 characters.' })
  agreements?: string[];

  @IsOptional()
  @IsBoolean()
  createTasks?: boolean;
}

export class CommentDto {
  @IsString({ message: 'Write a comment first.' })
  @MaxLength(1000, { message: 'Keep the comment under 1000 characters.' })
  text: string;
}

export class HypothesisDto {
  @IsString({ message: 'Hypothesis must be text.' })
  @MaxLength(1000, { message: 'Keep the hypothesis under 1000 characters.' })
  text: string;
}

export class UpdateSignalsDto {
  @IsOptional()
  @IsNumber({}, { message: 'Adoption must be a number between 0 and 100, or null for unknown.' })
  @Min(0, { message: 'Adoption must be between 0 and 100.' })
  @Max(100, { message: 'Adoption must be between 0 and 100.' })
  adoptionCurrent?: number | null;

  @IsOptional()
  @IsNumber({}, { message: 'Previous adoption must be a number between 0 and 100, or null.' })
  @Min(0)
  @Max(100)
  adoptionPrevious?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  adoptionUnknownReason?: string | null;

  @IsOptional()
  @IsIn(['positive', 'neutral', 'unreachable', 'unknown'], { message: 'Unknown sponsor status.' })
  sponsorStatus?: string;

  @IsOptional()
  @IsBoolean({ message: 'budgetApprovalPending must be true or false.' })
  budgetApprovalPending?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  resolveIssueIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  reopenIssueIds?: string[];
}
