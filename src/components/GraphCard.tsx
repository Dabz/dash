import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import type { ChartOptions, TooltipItem } from "chart.js";
import { Bar, Line } from "react-chartjs-2";
import type { UsageGraph } from "../types";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Filler, Tooltip, Legend);

export function GraphCard({ graph }: { graph: UsageGraph }) {
  const seriesWithValues = graph.series
    .map((series) => ({ ...series, points: series.points.filter((point) => point.value > 0) }))
    .filter((series) => series.points.length > 0);
  if (!seriesWithValues.length) return null;
  const allPoints = seriesWithValues.flatMap((series) => series.points);
  const labels = Array.from(new Set(allPoints.map((point) => point.label)));
  const chartData = {
    labels,
    datasets: seriesWithValues.map((series, index) => ({
      label: series.label,
      data: labels.map((label) => series.points.find((point) => point.label === label)?.value ?? 0),
      borderColor: chartPalette[index % chartPalette.length].stroke,
      backgroundColor: chartPalette[index % chartPalette.length].fill,
      tension: 0.35,
      borderWidth: 2,
      pointRadius: labels.length > 24 ? 0 : 2,
      fill: graph.kind === "line",
      borderRadius: 10,
    })),
  };
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: graph.series.length > 1, labels: { color: "#2c3e50", boxWidth: 10, usePointStyle: true } },
      tooltip: { callbacks: { label: (ctx: TooltipItem<"line"> | TooltipItem<"bar">) => `${ctx.dataset.label ?? graph.unit}: ${formatNumber(ctx.parsed.y ?? 0)} ${graph.unit}` } },
    },
    scales: {
      x: { ticks: { color: "#5a6c7d", maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { display: false } },
      y: { beginAtZero: true, ticks: { color: "#5a6c7d", callback: (value: string | number) => formatNumber(Number(value)) }, grid: { color: "rgba(44, 62, 80, 0.1)" } },
    },
  };
  return (
    <article className="card graph-card">
      <div className="graph-heading"><div><h2>{graph.title}</h2><p>{graph.description}</p></div><span>{graph.unit}</span></div>
      <div className="chart-canvas">
        {graph.kind === "line" ? <Line data={chartData} options={options as ChartOptions<"line">} /> : <Bar data={chartData} options={options as ChartOptions<"bar">} />}
      </div>
      <CompactBars points={allPoints.slice(0, 8)} unit={graph.unit} />
    </article>
  );
}

const chartPalette = [
  { stroke: "#2c3e50", fill: "rgba(44, 62, 80, 0.18)" },
  { stroke: "#1f7899", fill: "rgba(31, 120, 153, 0.2)" },
  { stroke: "#8c725e", fill: "rgba(140, 114, 94, 0.22)" },
  { stroke: "#f2a900", fill: "rgba(242, 169, 0, 0.24)" },
];

function CompactBars({ points, unit }: { points: Array<{ label: string; value: number }>; unit: string }) {
  if (!points.length) return null;
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <div className="compact-bars">
      {points.map((point) => <div className="compact-bar" key={point.label}><span>{point.label}</span><div><i style={{ width: `${(point.value / max) * 100}%` }} /></div><strong>{formatNumber(point.value)} {unit}</strong></div>)}
    </div>
  );
}

function formatNumber(value: number) {
  return Intl.NumberFormat("en", { notation: value >= 1000000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}
