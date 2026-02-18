'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { fetchTopEndorsements, useEndorsementQualifiers } from '@/hooks/useEndorsements';
import type { AuthorProfile } from '@/types/authorProfile';
import type { EndorsementRecord } from '@/services/endorsement.service';
import {
  ENDORSEMENT_QUALIFIER_LABELS,
  formatEndorsementQualifier,
} from '@/utils/endorsementQualifiers';
import { formatTimestamp } from '@/utils/date';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/utils/styles';
import { getAnecdoteTooltipLine, type NetworkLink, type NetworkNode } from './utils';
import { TOOLTIP_HEIGHT, TOOLTIP_WIDTH } from './constants';
import { EndorsementNetworkTooltip, type EndorsementNetworkTooltipState } from './Tooltip';
import { useEndorsementGraph } from './useEndorsementGraph';
import { useEndorsementNetworkSimulation } from './useEndorsementNetworkSimulation';

interface EndorsementNetworkProps {
  endorsements: EndorsementRecord[];
  currentAuthor: AuthorProfile;
  totalCount?: number;
  containerClassName?: string;
  showSummary?: boolean;
}

export default function EndorsementNetwork({
  endorsements,
  currentAuthor,
  totalCount,
  containerClassName,
  showSummary = true,
}: EndorsementNetworkProps) {
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomTransformRef = useRef<d3.ZoomTransform>(d3.zoomIdentity);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [tooltip, setTooltip] = useState<EndorsementNetworkTooltipState | null>(null);
  const [isBulkExpanding, setIsBulkExpanding] = useState(false);
  const [expandedByAuthorId, setExpandedByAuthorId] = useState<Record<number, EndorsementRecord[]>>(
    {}
  );
  const expandingAuthorIdsRef = useRef<Set<number>>(new Set());

  const { qualifiers: availableQualifiers } = useEndorsementQualifiers();

  const qualifierLabelMap = useMemo(() => {
    const labelMap = { ...ENDORSEMENT_QUALIFIER_LABELS };
    for (const qualifier of availableQualifiers) {
      labelMap[qualifier.code] = qualifier.label;
    }
    return labelMap;
  }, [availableQualifiers]);

  const centerEndorsements = totalCount ?? endorsements.length;

  const expandEndorserNetwork = useCallback(
    async (node: NetworkNode) => {
      const userId = node.userId;
      if (node.isCurrentUser || !userId) {
        return;
      }

      if (expandedByAuthorId[node.authorId] || expandingAuthorIdsRef.current.has(node.authorId)) {
        return;
      }

      expandingAuthorIdsRef.current.add(node.authorId);

      try {
        const expandedEndorsements = await queryClient.fetchQuery<EndorsementRecord[]>({
          queryKey: ['endorsementsTop', userId, 200],
          queryFn: () => fetchTopEndorsements(userId, 200),
          staleTime: 1000 * 60 * 5,
        });

        setExpandedByAuthorId((prev) => {
          if (prev[node.authorId]) {
            return prev;
          }
          return {
            ...prev,
            [node.authorId]: expandedEndorsements,
          };
        });
      } catch (error) {
        console.error('[EndorsementNetwork] Failed to load endorsements', error);
      } finally {
        expandingAuthorIdsRef.current.delete(node.authorId);
      }
    },
    [expandedByAuthorId, queryClient]
  );

  const collapseEndorserNetwork = useCallback((authorId: number) => {
    setExpandedByAuthorId((prev) => {
      if (!prev[authorId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[authorId];
      return next;
    });
  }, []);

  const toggleEndorserNetwork = useCallback(
    (node: NetworkNode) => {
      if (node.isCurrentUser || !node.userId) {
        return;
      }

      if (expandingAuthorIdsRef.current.has(node.authorId)) {
        return;
      }

      if (expandedByAuthorId[node.authorId]) {
        collapseEndorserNetwork(node.authorId);
        return;
      }

      void expandEndorserNetwork(node);
    },
    [collapseEndorserNetwork, expandEndorserNetwork, expandedByAuthorId]
  );

  const { nodes, links, linkBySourceId, uniqueEndorserCount } = useEndorsementGraph({
    endorsements,
    currentAuthor,
    centerEndorsements,
    expandedByAuthorId,
  });

  const secondLevelLoadableNodes = useMemo(
    () =>
      nodes.filter(
        (node) =>
          !node.isCurrentUser &&
          node.depth === 1 &&
          Boolean(node.userId) &&
          !expandedByAuthorId[node.authorId]
      ),
    [expandedByAuthorId, nodes]
  );
  const hasExpandedNodes = Object.keys(expandedByAuthorId).length > 0;
  const expandedAuthorIds = useMemo(
    () => Object.keys(expandedByAuthorId).map((authorId) => Number(authorId)),
    [expandedByAuthorId]
  );

  const endorserRadiusScale = useMemo(() => {
    const counts = nodes
      .filter((node) => !node.isCurrentUser)
      .map((node) => Math.max(node.endorsementsReceivedCount || 0, 1));

    if (counts.length === 0) {
      return () => 28;
    }

    const minCount = Math.min(...counts);
    const maxCount = Math.max(...counts);
    if (minCount === maxCount) {
      const radius = 28 + Math.sqrt(minCount) * 1.4;
      return () => radius;
    }

    const scale = d3.scaleSqrt().domain([minCount, maxCount]).range([28, 48]);
    return (count: number) => scale(Math.max(count, minCount));
  }, [nodes]);

  const getNodeRadius = useCallback(
    (node: NetworkNode) => {
      if (node.isCurrentUser) {
        return (22 + Math.min(centerEndorsements, 40) * 0.25) * 1.2;
      }
      return endorserRadiusScale(node.endorsementsReceivedCount) * 0.8;
    },
    [centerEndorsements, endorserRadiusScale]
  );

  const getRelationshipLabel = useCallback(
    (qualifier?: string) => {
      if (!qualifier) {
        return 'Unspecified relationship';
      }
      return formatEndorsementQualifier(qualifier, qualifierLabelMap) || 'Unspecified relationship';
    },
    [qualifierLabelMap]
  );

  const getTooltipPosition = useCallback(
    (event: MouseEvent) => {
      if (!containerRef.current) {
        return { x: 0, y: 0 };
      }
      const [pointerX, pointerY] = d3.pointer(event, containerRef.current);
      const padding = 12;
      const maxX = Math.max(padding, dimensions.width - TOOLTIP_WIDTH - padding);
      const maxY = Math.max(padding, dimensions.height - TOOLTIP_HEIGHT - padding);

      return {
        x: Math.min(maxX, Math.max(padding, pointerX + padding)),
        y: Math.min(maxY, Math.max(padding, pointerY + padding)),
      };
    },
    [dimensions.height, dimensions.width]
  );

  const showLinkTooltip = useCallback(
    (event: MouseEvent, link: NetworkLink) => {
      const { x, y } = getTooltipPosition(event);
      const lines = [
        `Relationship: ${getRelationshipLabel(link.qualifier)}`,
        `Endorsed: ${formatTimestamp(link.createdDate)}`,
      ];

      const anecdoteLine = getAnecdoteTooltipLine(link.anecdote);
      if (anecdoteLine) {
        lines.push(anecdoteLine);
      }

      setTooltip({
        x,
        y,
        title: `${link.endorserName} endorsed ${currentAuthor.fullName || 'this profile'}`,
        lines,
      });
    },
    [currentAuthor.fullName, getRelationshipLabel, getTooltipPosition]
  );

  const showNodeTooltip = useCallback(
    (event: MouseEvent, node: NetworkNode) => {
      const { x, y } = getTooltipPosition(event);
      const lines: string[] = [];

      if (node.isCurrentUser) {
        lines.push(`Endorsements received: ${centerEndorsements}`);
      } else {
        lines.push(`Endorsed by: ${node.endorsementsReceivedCount}`);
        const link = linkBySourceId[node.id];
        if (link) {
          lines.push(`Relationship: ${getRelationshipLabel(link.qualifier)}`);
          lines.push(`Endorsed: ${formatTimestamp(link.createdDate)}`);
          const anecdoteLine = getAnecdoteTooltipLine(link.anecdote);
          if (anecdoteLine) {
            lines.push(anecdoteLine);
          }
        } else {
          lines.push('Endorsed you');
        }
      }

      setTooltip({
        x,
        y,
        title: node.label,
        lines,
      });
    },
    [centerEndorsements, getRelationshipLabel, getTooltipPosition, linkBySourceId]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setDimensions({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });

    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, []);

  const clearTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  const loadSecondLevel = useCallback(async () => {
    if (isBulkExpanding || secondLevelLoadableNodes.length === 0) {
      return;
    }

    setTooltip(null);
    setIsBulkExpanding(true);
    try {
      for (const node of secondLevelLoadableNodes) {
        if (expandingAuthorIdsRef.current.has(node.authorId)) {
          continue;
        }
        await expandEndorserNetwork(node);
      }
    } finally {
      setIsBulkExpanding(false);
    }
  }, [expandEndorserNetwork, isBulkExpanding, secondLevelLoadableNodes]);

  const resetToFirstDegree = useCallback(() => {
    setTooltip(null);
    setExpandedByAuthorId({});
  }, []);

  useEndorsementNetworkSimulation({
    svgRef,
    containerRef,
    zoomTransformRef,
    dimensions,
    nodes,
    links,
    getNodeRadius,
    onLinkMouseMove: showLinkTooltip,
    onNodeMouseMove: showNodeTooltip,
    onNodeClick: toggleEndorserNetwork,
    onTooltipHide: clearTooltip,
    expandedAuthorIds,
  });

  const isPartial = typeof totalCount === 'number' && endorsements.length < totalCount;

  return (
    <div className="space-y-4">
      {showSummary && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-gray-600">
            <span className="font-medium text-gray-800">
              {endorsements.length}
              {isPartial ? ` of ${totalCount}` : ''}
            </span>{' '}
            endorsements from{' '}
            <span className="font-medium text-gray-800">{uniqueEndorserCount}</span> people
            <span className="ml-2 text-xs text-gray-500">Depth: 1 (direct only)</span>
          </div>
        </div>
      )}

      <div
        ref={containerRef}
        className={cn(
          'relative h-[520px] w-full overflow-hidden rounded-lg bg-white',
          containerClassName
        )}
      >
        <svg ref={svgRef} className="h-full w-full" />
        <EndorsementNetworkTooltip tooltip={tooltip} />
      </div>

      <div className="flex flex-col gap-2 text-xs text-gray-500 sm:flex-row sm:items-center sm:justify-between">
        <span>
          Hover for relationship details. Click a node to expand or collapse their network.
        </span>
        <button
          type="button"
          disabled={isBulkExpanding || (!hasExpandedNodes && secondLevelLoadableNodes.length === 0)}
          onClick={() => {
            if (hasExpandedNodes) {
              resetToFirstDegree();
              return;
            }
            void loadSecondLevel();
          }}
          className="self-start font-medium text-gray-700 underline underline-offset-2 hover:text-gray-900 disabled:cursor-not-allowed disabled:text-gray-400 sm:self-auto"
        >
          {isBulkExpanding
            ? 'Loading second degree...'
            : hasExpandedNodes
              ? 'Reset graph'
              : secondLevelLoadableNodes.length > 0
                ? 'Load second degree'
                : 'Second degree loaded'}
        </button>
      </div>
    </div>
  );
}
