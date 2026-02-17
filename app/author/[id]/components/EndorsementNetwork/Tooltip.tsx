import { TOOLTIP_WIDTH } from './constants';

export type EndorsementNetworkTooltipState = {
  x: number;
  y: number;
  title: string;
  lines: string[];
};

interface EndorsementNetworkTooltipProps {
  tooltip: EndorsementNetworkTooltipState | null;
}

export function EndorsementNetworkTooltip({ tooltip }: EndorsementNetworkTooltipProps) {
  if (!tooltip) {
    return null;
  }

  return (
    <div
      className="pointer-events-none absolute z-10 rounded-lg border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur-sm"
      style={{ left: tooltip.x, top: tooltip.y, maxWidth: TOOLTIP_WIDTH }}
    >
      <div className="text-sm font-semibold text-gray-900">{tooltip.title}</div>
      {tooltip.lines.map((line, index) => (
        <div key={`${line}-${index}`} className="mt-1 text-xs text-gray-600">
          {line}
        </div>
      ))}
    </div>
  );
}
