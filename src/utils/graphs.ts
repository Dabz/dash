import type { UsageGraph } from "../types";

export function visibleGraphs(graphs: UsageGraph[]) {
  return graphs.filter((graph) => graph.series.some((series) => series.points.some((point) => point.value > 0)));
}
