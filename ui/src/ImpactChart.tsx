import {t,useLocale} from "./i18n/index";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { CategoryMetric } from './api';
import { EmptyState, formatTitle } from './components/ui';

export default function ImpactChart({ categories }: { categories: CategoryMetric[] }) {
  useLocale();
  const hasAnyData = categories.some(
    (c) => c.requested > 0 || c.allocated > 0 || c.delivered > 0 || c.available > 0,
  );

  if (!hasAnyData) {
    return (
      <EmptyState icon={<BarChart3 size={28} aria-hidden="true" />} title={t("No item activity yet")}>{t("When requests, allocations, or stock counts are recorded in this workspace, category bars appear here automatically.")+" "}</EmptyState>
    );
  }

  const data = categories.map((c) => ({
    ...c,
    label: formatTitle(c.category),
  }));

  return (
    <div
      style={{ width: '100%', height: 270, minWidth: 0 }}
      aria-label={t("Requested, allocated, and delivered units by category. Unlike units are shown separately.")}
    >
      <ResponsiveContainer width="100%" height={270}>
        <BarChart data={data} margin={{ left: -10, right: 12, top: 10, bottom: 12 }}>
          <CartesianGrid stroke="#e5e0d4" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: '#374c59', fontSize: 12, fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            axisLine={{ stroke: '#dad4c7' }}
            tickLine={false}
            interval={0}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: '#566974', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              background: '#0f1f2e',
              border: '1px solid #294359',
              borderRadius: '6px',
              color: '#f4f2eb',
              fontSize: '12px',
              fontFamily: 'Plus Jakarta Sans, sans-serif',
            }}
            itemStyle={{ color: '#f4f2eb' }}
            cursor={{ fill: 'rgba(14, 94, 89, 0.08)' }}
          />
          <Legend
            wrapperStyle={{
              fontSize: '12px',
              fontFamily: 'Plus Jakarta Sans, sans-serif',
              paddingTop: '8px',
            }}
          />
          <Bar
            dataKey="requested"
            name="Requested"
            fill="#c98a32"
            radius={[2, 2, 0, 0]}
            isAnimationActive={true}
            animationDuration={320}
          />
          <Bar
            dataKey="allocated"
            name="Allocated"
            fill="#568783"
            radius={[2, 2, 0, 0]}
            isAnimationActive={true}
            animationDuration={320}
          />
          <Bar
            dataKey="delivered"
            name="Delivered"
            fill="#0e5e59"
            radius={[2, 2, 0, 0]}
            isAnimationActive={true}
            animationDuration={320}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
