import type {
  AgentExecutionRecord,
  AgentReport,
  AuditEvent,
  EvidenceSnapshot,
  Opportunity,
  ProposalRecord,
  ProposalStatusChange,
  RiskAssessment,
  TreasurerProposalRecord,
} from "@/types/domain";

export interface InMemoryIntelligenceStore {
  opportunities: Opportunity[];
  proposals: ProposalRecord[];
  evidenceSnapshots: EvidenceSnapshot[];
  agentReports: AgentReport[];
  riskAssessments: RiskAssessment[];
  treasurerProposals: TreasurerProposalRecord[];
  agentExecutions: AgentExecutionRecord[];
  proposalStatusChanges: ProposalStatusChange[];
  auditEvents: AuditEvent[];
  auditSequence: number;
}

const globalForStore = globalThis as unknown as {
  __aiCommitteePreviewStore?: InMemoryIntelligenceStore;
};

function createEmptyStore(): InMemoryIntelligenceStore {
  return {
    opportunities: [],
    proposals: [],
    evidenceSnapshots: [],
    agentReports: [],
    riskAssessments: [],
    treasurerProposals: [],
    agentExecutions: [],
    proposalStatusChanges: [],
    auditEvents: [],
    auditSequence: 0,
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
