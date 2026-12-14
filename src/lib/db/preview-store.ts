import type {
  AgentExecutionRecord,
  AgentReport,
  ApprovalRequestRecord,
  AuditEvent,
  Committee,
  EvidenceSnapshot,
  Member,
  Opportunity,
  ProposalRecord,
  ProposalStatusChange,
  RiskAssessment,
  TransactionSummary,
  TreasurerProposalRecord,
  TreasuryPolicy,
  VoteRecord,
} from "@/types/domain";

export interface InMemoryIntelligenceStore {
  committeeOverride: Committee | null;
  members: Member[];
  policies: TreasuryPolicy[];
  opportunities: Opportunity[];
  proposals: ProposalRecord[];
  evidenceSnapshots: EvidenceSnapshot[];
  agentReports: AgentReport[];
  riskAssessments: RiskAssessment[];
  treasurerProposals: TreasurerProposalRecord[];
  agentExecutions: AgentExecutionRecord[];
  proposalStatusChanges: ProposalStatusChange[];
  approvalRequests: ApprovalRequestRecord[];
  votes: VoteRecord[];
  transactions: TransactionSummary[];
  auditEvents: AuditEvent[];
  auditSequence: number;
  authNonces: Set<string>;
}

const globalForStore = globalThis as unknown as {
  __aiCommitteePreviewStore?: InMemoryIntelligenceStore;
};

function createEmptyStore(): InMemoryIntelligenceStore {
  return {
    committeeOverride: null,
    members: [],
    policies: [],
    opportunities: [],
    proposals: [],
    evidenceSnapshots: [],
    agentReports: [],
    riskAssessments: [],
    treasurerProposals: [],
    agentExecutions: [],
    proposalStatusChanges: [],
    approvalRequests: [],
    votes: [],
    transactions: [],
    auditEvents: [],
    auditSequence: 0,
    authNonces: new Set<string>(),
  };
}

export function getPreviewStore(): InMemoryIntelligenceStore {
  if (!globalForStore.__aiCommitteePreviewStore) {
    globalForStore.__aiCommitteePreviewStore = createEmptyStore();
  }
  return globalForStore.__aiCommitteePreviewStore;
}

export function resetPreviewStore(): void {
  globalForStore.__aiCommitteePreviewStore = createEmptyStore();
}
