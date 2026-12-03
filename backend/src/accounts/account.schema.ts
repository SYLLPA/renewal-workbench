import { Schema } from 'mongoose';

const IssueSchema = new Schema(
  { id: String, title: String, severity: { type: String, enum: ['critical', 'minor'] }, status: { type: String, enum: ['open', 'resolved'] } },
  { _id: false },
);

const SignalsSchema = new Schema(
  {
    adoptionCurrent: { type: Number, default: null },
    adoptionPrevious: { type: Number, default: null },
    adoptionUnknownReason: { type: String, default: null },
    sponsorStatus: { type: String, enum: ['positive', 'neutral', 'unreachable', 'unknown'] },
    budgetApprovalPending: Boolean,
    issues: [IssueSchema],
  },
  { _id: false },
);

const PlanSchema = new Schema(
  {
    id: String,
    kind: { type: String, enum: ['intervention', 'info-request'] },
    problemType: String,
    intervention: String,
    deliveryMode: { type: String, enum: ['in-person', 'owner'] },
    owner: String,
    followUpDate: String,
    status: { type: String, enum: ['planned', 'in-progress', 'done', 'cancelled'] },
    missing: { type: String, default: null },
    matchesProblem: { type: Boolean, default: true },
    outcomeNote: { type: String, default: null },
    createdAt: String,
    completedAt: { type: String, default: null },
  },
  { _id: false },
);

const LogSchema = new Schema({ at: String, actor: String, text: String }, { _id: false });

export const AccountSchema = new Schema(
  {
    _id: String,
    name: String,
    acvUsd: Number,
    renewalDate: String,
    accountOwner: String,
    signals: SignalsSchema,
    hypothesis: { type: String, default: '' },
    plans: [PlanSchema],
    log: [LogSchema],
  },
  { versionKey: false },
);

export const MetaSchema = new Schema({ _id: String, sampleDay: String }, { versionKey: false });
