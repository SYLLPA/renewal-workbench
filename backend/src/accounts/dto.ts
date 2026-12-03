import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min, IsArray } from 'class-validator';
import { INTERVENTIONS } from './rules';
import { OWNERS } from './seed';

const PROBLEMS = ['technical', 'adoption', 'commercial', 'sponsor', 'missing-data'];

export class CreatePlanDto {
  @IsIn(PROBLEMS, { message: 'Choose the problem this plan addresses.' })
  problemType: string;

  @IsIn(Object.values(INTERVENTIONS), { message: 'Choose an intervention.' })
  intervention: string;

  @IsIn(['in-person', 'owner'], { message: 'Choose a delivery mode: in-person slot or owner follow-through.' })
  deliveryMode: string;

  @IsIn(OWNERS, { message: 'Choose an owner from the list.' })
  owner: string;

  @IsString({ message: 'Follow-up date is required (YYYY-MM-DD).' })
  followUpDate: string;

  @IsIn(['planned', 'in-progress'], { message: 'Status must be planned or in-progress.' })
  status: string;
}

export class CreateInfoRequestDto {
  @IsString({ message: 'Describe what information is missing.' })
  @MaxLength(500, { message: 'Keep it under 500 characters.' })
  missing: string;

  @IsIn(OWNERS, { message: 'Choose the account owner who will obtain the data.' })
  owner: string;

  @IsString({ message: 'Due date is required (YYYY-MM-DD).' })
  followUpDate: string;
}

export class UpdatePlanDto {
  @IsOptional()
  @IsIn(['planned', 'in-progress', 'done', 'cancelled'], { message: 'Unknown status.' })
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000, { message: 'Keep the outcome note under 1000 characters.' })
  outcomeNote?: string;

  @IsIn(['manager', 'owner'], { message: 'actor must be manager or owner.' })
  actor: string;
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
  @IsString({ each: true })
  resolveIssueIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  reopenIssueIds?: string[];
}
