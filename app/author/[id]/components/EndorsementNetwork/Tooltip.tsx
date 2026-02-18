import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TOOLTIP_WIDTH } from './constants';

export type EndorsementNetworkTooltipState = {
  x: number;
  y: number;
  anchorY: number;
  side: 'left' | 'right';
  title: string;
  subtitle?: string;
  detail?: string;
  anecdote?: string | null;
};

interface EndorsementNetworkTooltipProps {
  tooltip: EndorsementNetworkTooltipState | null;
}

export function EndorsementNetworkTooltip({ tooltip }: EndorsementNetworkTooltipProps) {
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ x: number; y: number; tailTop: number } | null>(null);

  const tooltipKey = useMemo(() => {
    if (!tooltip) {
      return null;
    }
    return `${tooltip.x}|${tooltip.y}|${tooltip.anchorY}|${tooltip.side}|${tooltip.title}|${tooltip.subtitle || ''}|${tooltip.detail || ''}|${tooltip.anecdote || ''}`;
  }, [tooltip]);

  useLayoutEffect(() => {
    if (!tooltip) {
      setLayout(null);
      return;
    }

    const element = tooltipRef.current;
    if (!element) {
      setLayout({ x: tooltip.x, y: tooltip.y, tailTop: 28 });
      return;
    }

    const parent = element.offsetParent as HTMLElement | null;
    const parentWidth = parent?.clientWidth ?? Number.POSITIVE_INFINITY;
    const parentHeight = parent?.clientHeight ?? Number.POSITIVE_INFINITY;
    const padding = 12;
    const maxX = Math.max(padding, parentWidth - element.offsetWidth - padding);
    const maxY = Math.max(padding, parentHeight - element.offsetHeight - padding);
    const nextPosition = {
      x: Math.min(maxX, Math.max(padding, tooltip.x)),
      y: Math.min(maxY, Math.max(padding, tooltip.y)),
    };
    const minTailTop = 20;
    const maxTailTop = Math.max(minTailTop, element.offsetHeight - 20);
    const rawTailTop = tooltip.anchorY - nextPosition.y;
    const tailTop = Math.min(maxTailTop, Math.max(minTailTop, rawTailTop));

    setLayout((prev) => {
      if (
        prev &&
        prev.x === nextPosition.x &&
        prev.y === nextPosition.y &&
        prev.tailTop === tailTop
      ) {
        return prev;
      }
      return { ...nextPosition, tailTop };
    });
  }, [tooltipKey, tooltip]);

  if (!tooltip) {
    return null;
  }

  return (
    <div
      ref={tooltipRef}
      className="pointer-events-none absolute z-10"
      style={{
        left: layout?.x ?? tooltip.x,
        top: layout?.y ?? tooltip.y,
        maxWidth: TOOLTIP_WIDTH,
      }}
    >
      <div
        className={`absolute h-3 w-3 -translate-y-1/2 rotate-45 border-gray-200 bg-white/95 ${
          tooltip.side === 'right'
            ? 'left-0 -translate-x-1/2 border-b border-l'
            : 'right-0 translate-x-1/2 border-r border-t'
        }`}
        style={{ top: layout?.tailTop ?? 28 }}
      />
      <div
        className="rounded-2xl border border-gray-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm"
        style={{
          maxHeight: 'calc(100% - 24px)',
          overflowY: 'auto',
        }}
      >
        <div className="relative text-[15px] font-semibold leading-5 text-gray-900">
          {tooltip.title}
        </div>
        {tooltip.subtitle && (
          <p className="mt-0.5 text-sm leading-5 text-gray-600">{tooltip.subtitle}</p>
        )}
        {tooltip.detail && (
          <p className="mt-1 text-xs font-medium text-gray-500">{tooltip.detail}</p>
        )}
        {tooltip.anecdote && (
          <blockquote className="mt-2 rounded-r-lg border-l-4 border-gray-300 bg-gray-50 px-3 py-2 text-sm italic text-gray-700">
            "{tooltip.anecdote}"
          </blockquote>
        )}
      </div>
    </div>
  );
}
