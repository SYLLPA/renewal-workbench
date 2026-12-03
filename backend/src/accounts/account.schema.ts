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
    kind: { type: String, enum: ['intervention', 'info-request'] },
    intervention: String,
    owner: String,
    followUpDate: String,
    commitment: { type: String, default: '' },
    missing: { type: String, default: null },
    matchesProblem: { type: Boolean, default: true },
    savedAt: String,
  },
  { _id: false },
);

const TaskSchema = new Schema(
  {
    id: String,
    title: String,
    assignee: { type: String, enum: ['cs', 'owner'] },
    due: String,
    done: Boolean,
    source: String,
    createdAt: String,
    doneAt: { type: String, default: null },
  },
  { _id: false },
);

const MeetingSchema = new Schema(
  { id: String, date: String, attendees: String, notes: String, agreements: [String], createdAt: String },
  { _id: false },
);

const LogSchema = new Schema({ at: String, day: String, actor: String, kind: String, text: String }, { _id: false });

export const AccountSchema = new Schema(
  {
    _id: String,
    name: String,
    acvUsd: Number,
    renewalDate: String,
    accountOwner: String,
    signals: SignalsSchema,
    hypothesis: { type: String, default: '' },
    plan: { type: PlanSchema, default: null },
    tasks: [TaskSchema],
    meetings: [MeetingSchema],
    log: [LogSchema],
  },
  { versionKey: false },
);

/** One card in the weekly plan grid. */
export const ItemSchema = new Schema(
  {
    _id: String,
    accountId: String,
    lane: { type: String, enum: ['cs', 'owner'] },
    week: Number,
    status: { type: String, enum: ['suggested', 'approved', 'joining', 'accepted', 'declined', 'done'] },
    what: String,
    parentId: { type: String, default: null },
    order: Number,
  },
  { versionKey: false },
);

export const MetaSchema = new Schema({ _id: String, sampleDay: String }, { versionKey: false });
