import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend
} from 'recharts';
import {BarChart3} from 'lucide-react';
import type {CategoryMetric} from './api';

const labelize = (s: string) =>
  s.replace(/(^|\s|[-.])\w/g, (m) => m.replace(/[.-]/, ' ').toUpperCase());

export default function ImpactChart({categories}: {categories: CategoryMetric[]}) {
  const hasAny = categories.some(
    (c) => c.requested > 0 || c.allocated > 0 || c.delivered > 0
  );

  const data = categories.map((c) => ({
    ...c,
    label: labelize(c.category)
  }));

  if (!categories.length || !hasAny) {
    return (
      <div className="empty chart-empty" role="status">
        <BarChart3 size={28} />
        <p>
          <strong>No fulfillment activity yet.</strong> Live bar totals appear automatically as
          requests are created, matched, and verified.
        </p>
      </div>
    );
  }

  return (
    <div
      className="chart"
      aria-label="Requested, allocated and delivered units by category"
    >
      <ResponsiveContainer width="100%" height={268}>
        <BarChart
          data={data}
          margin={{left: -10, right: 10, top: 10, bottom: 10}}
          barGap={4}
          barCategoryGap="24%"
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2dfd5" />
          <XAxis
            dataKey="label"
            tick={{fontSize: 11.5, fill: '#4b5c69', fontWeight: 500}}
            axisLine={{stroke: '#d5d1c6'}}
            tickLine={false}
            interval={0}
          />
          <YAxis
            allowDecimals={false}
            tick={{fontSize: 11, fill: '#5a6b78'}}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{fill: 'rgba(11, 110, 116, 0.06)'}}
            contentStyle={{
              background: '#0f1f2e',
              color: '#f6f4ee',
              border: '1px solid rgba(123, 208, 212, 0.3)',
              borderRadius: '8px',
              fontSize: '12.5px',
              boxShadow: '0 10px 24px rgba(15, 31, 46, 0.18)'
            }}
            labelStyle={{color: '#8ad3d7', fontWeight: 700, marginBottom: '4px'}}
            itemStyle={{color: '#f6f4ee', padding: '1px 0'}}
          />
          <Legend
            iconType="circle"
            iconSize={8}
            wrapperStyle={{fontSize: '12px', paddingTop: '8px', color: '#3d4f5f'}}
          />
          <Bar
            dataKey="requested"
            name="Requested"
            fill="#d98212"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
          <Bar
            dataKey="allocated"
            name="Allocated"
            fill="#61a1a5"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
          <Bar
            dataKey="delivered"
            name="Delivered"
            fill="#0b6e74"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
