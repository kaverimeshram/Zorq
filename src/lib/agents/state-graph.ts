export const START = "__start__" as const;
export const END = "__end__" as const;

export type GraphNodeFn<S> = (state: S) => Promise<Partial<S>> | Partial<S>;
export type ConditionalEdgeFn<S> = (state: S) => string;

export interface GraphExecutionTraceEntry {
  node: string;
  stepOrder: number;
  startedAt: string;
  completedAt: string;
  nextNode: string;
}

/**
 * Typed LangGraph-style StateGraph runtime compatible with Node.js Server Actions / Route Handlers.
 * Follows the exact state-machine semantics from docs/agent-workflow.md (nodes, conditional edges,
 * bounded execution steps, and per-node transition trace).
 */
export class StateGraph<S extends Record<string, unknown>> {
  private readonly nodes = new Map<string, GraphNodeFn<S>>();
  private readonly directEdges = new Map<string, string>();
  private readonly conditionalEdges = new Map<string, ConditionalEdgeFn<S>>();

  addNode(name: string, fn: GraphNodeFn<S>): this {
    if (name === START || name === END) {
      throw new Error(`Reserved node name: ${name}`);
    }
    this.nodes.set(name, fn);
    return this;
  }

  addEdge(from: string, to: string): this {
    this.directEdges.set(from, to);
    return this;
  }

  addConditionalEdges(from: string, router: ConditionalEdgeFn<S>): this {
    this.conditionalEdges.set(from, router);
    return this;
  }

  async invoke(
    initialState: S,
    options: { maxSteps?: number } = {}
  ): Promise<{ state: S; trace: GraphExecutionTraceEntry[] }> {
    const maxSteps = options.maxSteps ?? 15;
    let state: S = { ...initialState };
    const trace: GraphExecutionTraceEntry[] = [];

    let currentNode: string = this.directEdges.get(START) ?? "";
    if (!currentNode) {
      throw new Error("StateGraph has no entry edge from START");
    }

    let stepOrder = 0;
    while (currentNode !== END) {
      stepOrder += 1;
      if (stepOrder > maxSteps) {
        throw new Error(`StateGraph exceeded maxSteps (${maxSteps}) at node "${currentNode}"`);
      }

      const fn = this.nodes.get(currentNode);
      if (!fn) {
        throw new Error(`Unknown graph node: "${currentNode}"`);
      }

      const startedAt = new Date().toISOString();
      const patch = await fn(state);
      state = { ...state, ...patch };
      const completedAt = new Date().toISOString();

      const router = this.conditionalEdges.get(currentNode);
      const nextNode: string = router ? router(state) : this.directEdges.get(currentNode) ?? END;

      trace.push({
        node: currentNode,
        stepOrder,
        startedAt,
        completedAt,
        nextNode,
      });

      currentNode = nextNode;
    }

    return { state, trace };
  }
}
