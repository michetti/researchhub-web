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

type NetworkNode = d3.SimulationNodeDatum & {
  id: string;
  authorId: number;
  userId?: number;
  label: string;
  isCurrentUser: boolean;
  depth: number;
  clusterAnchorId?: number;
  endorsementsCount: number;
  endorsementsReceivedCount: number;
  profileUrl: string;
  imageUrl?: string | null;
  initials: string;
  placeholderColor: string;
  placeholderTextColor: string;
};

type NetworkLink = d3.SimulationLinkDatum<NetworkNode> & {
  id: string;
  qualifier?: string;
  anecdote?: string;
  createdDate: string;
  endorserName: string;
  isReciprocal: boolean;
};

type TooltipState = {
  x: number;
  y: number;
  title: string;
  lines: string[];
};

type MarkerDatum = {
  id: string;
  color: string;
  position: 'start' | 'end';
};

interface EndorsementNetworkProps {
  endorsements: EndorsementRecord[];
  currentAuthor: AuthorProfile;
  totalCount?: number;
  containerClassName?: string;
  showSummary?: boolean;
}

const AVATAR_BG_COLORS = [
  '#e0f2fe',
  '#dcfce7',
  '#fef9c3',
  '#ffedd5',
  '#ffe4e6',
  '#e0e7ff',
  '#cffafe',
];

const AVATAR_TEXT_COLORS = [
  '#0f172a',
  '#166534',
  '#92400e',
  '#9a3412',
  '#9f1239',
  '#1e1b4b',
  '#155e75',
];

const TOOLTIP_WIDTH = 260;
const TOOLTIP_HEIGHT = 120;

const getInitials = (name: string) => {
  const parts = name.trim().split(' ').filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

const getColorIndex = (value: string) => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = value.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash) % AVATAR_BG_COLORS.length;
};

const getMarkerId = (color: string, position: 'start' | 'end') =>
  `arrow-${position}-${color.replace(/[^a-zA-Z0-9]/g, '')}`;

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
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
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

  const { nodes, links, linkBySourceId, uniqueEndorserCount } = useMemo(() => {
    const nodeMap = new Map<number, NetworkNode>();
    const linkMap: Record<string, NetworkLink> = {};

    const currentLabel =
      currentAuthor.fullName?.trim() ||
      `${currentAuthor.firstName || ''} ${currentAuthor.lastName || ''}`.trim() ||
      'Current user';
    const currentProfileUrl = currentAuthor.profileUrl || `/author/${currentAuthor.id}`;
    const currentColorIndex = getColorIndex(currentLabel);

    const currentNode: NetworkNode = {
      id: `author-${currentAuthor.id}`,
      authorId: currentAuthor.id,
      userId: currentAuthor.userId,
      label: currentLabel,
      isCurrentUser: true,
      depth: 0,
      clusterAnchorId: undefined,
      endorsementsCount: endorsements.length,
      endorsementsReceivedCount: centerEndorsements,
      profileUrl: currentProfileUrl,
      imageUrl: currentAuthor.profileImage || null,
      initials: getInitials(currentLabel),
      placeholderColor: AVATAR_BG_COLORS[currentColorIndex],
      placeholderTextColor: AVATAR_TEXT_COLORS[currentColorIndex],
    };

    nodeMap.set(currentAuthor.id, currentNode);

    const links: NetworkLink[] = [];
    const expandedEntries = Object.entries(expandedByAuthorId).flatMap(
      ([targetAuthorId, expandedEndorsements]) =>
        expandedEndorsements.map((endorsement) => ({
          endorsement,
          targetAuthorId: Number(targetAuthorId),
        }))
    );

    for (const endorsement of endorsements) {
      const author = endorsement.endorserAuthor;
      if (!author?.id) continue;

      const nodeId = `author-${author.id}`;
      const endorsedByCount = endorsement.endorserInDegree ?? 0;
      const isExpandedHub = Boolean(expandedByAuthorId[author.id]);
      const existingNode = nodeMap.get(author.id);
      if (existingNode) {
        existingNode.endorsementsCount += 1;
        existingNode.endorsementsReceivedCount = Math.max(
          existingNode.endorsementsReceivedCount,
          endorsedByCount
        );
        if (isExpandedHub) {
          existingNode.clusterAnchorId = author.id;
        }
      } else {
        const label =
          `${author.firstName || ''} ${author.lastName || ''}`.trim() || 'Unknown author';
        const colorIndex = getColorIndex(label);
        nodeMap.set(author.id, {
          id: nodeId,
          authorId: author.id,
          userId: endorsement.endorserUser,
          label,
          isCurrentUser: false,
          depth: 1,
          clusterAnchorId: isExpandedHub ? author.id : undefined,
          endorsementsCount: 1,
          endorsementsReceivedCount: endorsedByCount,
          profileUrl: `/author/${author.id}`,
          imageUrl: author.profileImage || null,
          initials: getInitials(label),
          placeholderColor: AVATAR_BG_COLORS[colorIndex],
          placeholderTextColor: AVATAR_TEXT_COLORS[colorIndex],
        });
      }

      const endorserName =
        `${author.firstName || ''} ${author.lastName || ''}`.trim() || 'Unknown author';

      const link: NetworkLink = {
        id: `endorsement-${endorsement.id}`,
        source: nodeId,
        target: currentNode.id,
        qualifier: endorsement.qualifier,
        anecdote: endorsement.anecdote,
        createdDate: endorsement.createdDate,
        endorserName,
        isReciprocal: endorsement.isReciprocal ?? false,
      };

      links.push(link);
      linkMap[nodeId] = link;
    }

    for (const entry of expandedEntries) {
      const { endorsement, targetAuthorId } = entry;
      const author = endorsement.endorserAuthor;
      if (!author?.id) continue;

      const targetNodeId = `author-${targetAuthorId}`;
      if (!nodeMap.has(targetAuthorId)) {
        continue;
      }

      const sourceNodeId = `author-${author.id}`;
      const endorsedByCount = endorsement.endorserInDegree ?? 0;
      const existingNode = nodeMap.get(author.id);

      if (existingNode) {
        existingNode.endorsementsCount += 1;
        existingNode.endorsementsReceivedCount = Math.max(
          existingNode.endorsementsReceivedCount,
          endorsedByCount
        );
        existingNode.depth = Math.min(existingNode.depth, 2);
        if (existingNode.depth > 1 && !existingNode.clusterAnchorId) {
          existingNode.clusterAnchorId = targetAuthorId;
        }
      } else {
        const label =
          `${author.firstName || ''} ${author.lastName || ''}`.trim() || 'Unknown author';
        const colorIndex = getColorIndex(label);
        nodeMap.set(author.id, {
          id: sourceNodeId,
          authorId: author.id,
          userId: endorsement.endorserUser,
          label,
          isCurrentUser: false,
          depth: 2,
          clusterAnchorId: targetAuthorId,
          endorsementsCount: 1,
          endorsementsReceivedCount: endorsedByCount,
          profileUrl: `/author/${author.id}`,
          imageUrl: author.profileImage || null,
          initials: getInitials(label),
          placeholderColor: AVATAR_BG_COLORS[colorIndex],
          placeholderTextColor: AVATAR_TEXT_COLORS[colorIndex],
        });
      }

      const endorserName =
        `${author.firstName || ''} ${author.lastName || ''}`.trim() || 'Unknown author';

      const link: NetworkLink = {
        id: `endorsement-${endorsement.id}`,
        source: sourceNodeId,
        target: targetNodeId,
        qualifier: endorsement.qualifier,
        anecdote: endorsement.anecdote,
        createdDate: endorsement.createdDate,
        endorserName,
        isReciprocal: endorsement.isReciprocal ?? false,
      };

      links.push(link);

      if (!linkMap[sourceNodeId]) {
        linkMap[sourceNodeId] = link;
      }
    }

    const uniqueEndorserCount = new Set(
      endorsements
        .map((endorsement) => endorsement.endorserAuthor?.id)
        .filter((id): id is number => typeof id === 'number')
    ).size;

    return {
      nodes: Array.from(nodeMap.values()),
      links,
      linkBySourceId: linkMap,
      uniqueEndorserCount,
    };
  }, [centerEndorsements, endorsements, currentAuthor, expandedByAuthorId]);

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
      const relationship = getRelationshipLabel(link.qualifier);
      const lines = [
        `Relationship: ${relationship}`,
        `Endorsed: ${formatTimestamp(link.createdDate)}`,
      ];

      if (link.anecdote) {
        const anecdote = link.anecdote.trim();
        if (anecdote) {
          const truncated =
            anecdote.length > 140 ? `${anecdote.slice(0, 140).trim()}...` : anecdote;
          lines.push(`Anecdote: ${truncated}`);
        }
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
          if (link.anecdote) {
            const anecdote = link.anecdote.trim();
            if (anecdote) {
              const truncated =
                anecdote.length > 140 ? `${anecdote.slice(0, 140).trim()}...` : anecdote;
              lines.push(`Anecdote: ${truncated}`);
            }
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

  useEffect(() => {
    if (
      !svgRef.current ||
      !containerRef.current ||
      dimensions.width === 0 ||
      dimensions.height === 0
    ) {
      return;
    }

    const svg = d3.select<SVGSVGElement, unknown>(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${dimensions.width} ${dimensions.height}`);

    const defs = svg.append('defs');
    const graphGroup = svg.append('g').attr('class', 'graph-layer');
    const linkGroup = graphGroup.append('g');
    const nodeGroup = graphGroup.append('g');

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.5, 2.5])
      .filter((event) => {
        if (event.type === 'wheel') {
          return true;
        }

        if (event.type.startsWith('touch')) {
          const touchCount = event.touches ? event.touches.length : 0;
          if (touchCount > 1) {
            return true;
          }
        }

        const target = event.target as Element | null;
        if (!target) {
          return true;
        }

        return !target.closest('g.node-visual');
      })
      .on('zoom', (event) => {
        zoomTransformRef.current = event.transform;
        graphGroup.attr('transform', event.transform.toString());
      });

    svg.call(zoomBehavior);
    svg.call(zoomBehavior.transform, zoomTransformRef.current ?? d3.zoomIdentity);

    const clipPaths = defs
      .selectAll<SVGClipPathElement, NetworkNode>('clipPath')
      .data(nodes, (d: NetworkNode) => d.id)
      .join('clipPath')
      .attr('id', (d) => `clip-${d.id}`);

    clipPaths
      .selectAll<SVGCircleElement, NetworkNode>('circle')
      .data((d) => [d])
      .join('circle')
      .attr('r', (d) => getNodeRadius(d))
      .attr('cx', 0)
      .attr('cy', 0);

    const linkColor = '#94a3b8';
    const getLinkColor = (_link: NetworkLink) => linkColor;
    const markerColors = Array.from(new Set(links.map((link) => getLinkColor(link))));
    const markerData: MarkerDatum[] = markerColors.flatMap((color) => [
      { id: getMarkerId(color, 'end'), color, position: 'end' },
      { id: getMarkerId(color, 'start'), color, position: 'start' },
    ]);

    const markers = defs
      .selectAll<SVGMarkerElement, MarkerDatum>('marker')
      .data(markerData, (d: MarkerDatum) => d.id)
      .join('marker')
      .attr('id', (d) => d.id)
      .attr('viewBox', '0 0 10 10')
      .attr('markerWidth', 8)
      .attr('markerHeight', 8)
      .attr('refX', 10)
      .attr('refY', 5)
      .attr('orient', (d) => (d.position === 'end' ? 'auto' : 'auto-start-reverse'))
      .attr('markerUnits', 'userSpaceOnUse');

    markers
      .selectAll<SVGPathElement, MarkerDatum>('path')
      .data((d) => [d])
      .join('path')
      .attr('d', 'M0,0 L10,5 L0,10 L2,5 Z')
      .attr('fill', (d) => d.color);

    const centerX = dimensions.width / 2;
    const centerY = dimensions.height / 2;
    const expandedHubIds = nodes
      .filter((node) => node.depth === 1 && node.clusterAnchorId === node.authorId)
      .map((node) => node.authorId);
    const hasSecondRing = nodes.some((node) => node.depth >= 2);
    const baseSpan = Math.min(dimensions.width, dimensions.height);
    const clusterSpacing =
      expandedHubIds.length > 0
        ? Math.min(320, Math.max(200, dimensions.width / (expandedHubIds.length + 1)))
        : Math.min(220, Math.max(160, baseSpan * 0.45));
    const centerAnchorX = centerX + (expandedHubIds.length > 0 ? clusterSpacing * 0.35 : 0);
    const centerAnchorY = centerY;
    const clusterAnchors = new Map<number, { x: number; y: number }>();

    expandedHubIds.forEach((id, index) => {
      const side = index % 2 === 0 ? -1 : 1;
      const distance = clusterSpacing * (Math.floor(index / 2) + 1);
      const x = centerAnchorX + side * distance;
      const y = centerAnchorY + (index % 2 === 0 ? -30 : 30);
      clusterAnchors.set(id, { x, y });
    });

    const getAnchor = (node: NetworkNode) => {
      if (node.isCurrentUser) {
        return { x: centerAnchorX, y: centerAnchorY };
      }

      if (node.clusterAnchorId && clusterAnchors.has(node.clusterAnchorId)) {
        return clusterAnchors.get(node.clusterAnchorId) ?? { x: centerAnchorX, y: centerAnchorY };
      }

      return { x: centerAnchorX, y: centerAnchorY };
    };

    nodes.forEach((node) => {
      if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
        const anchor = getAnchor(node);
        node.x = anchor.x + (Math.random() - 0.5) * 24;
        node.y = anchor.y + (Math.random() - 0.5) * 24;
      }
    });

    const nodeById = new Map(nodes.map((node) => [node.id, node]));

    const linkForce = d3
      .forceLink<NetworkNode, NetworkLink>(links)
      .id((d) => d.id)
      .distance((link) => {
        const source =
          typeof link.source === 'string'
            ? nodeById.get(link.source)
            : (link.source as NetworkNode);
        const target =
          typeof link.target === 'string'
            ? nodeById.get(link.target)
            : (link.target as NetworkNode);

        if (!source || !target) {
          return 120;
        }

        if (source?.isCurrentUser || target?.isCurrentUser) {
          const other = source.isCurrentUser ? target : source;
          if (other && other.clusterAnchorId === other.authorId) {
            return Math.max(160, clusterSpacing * 1.05);
          }
          return Math.max(130, clusterSpacing * 0.65);
        }

        if (source.depth === 2 || target.depth === 2) {
          return Math.max(110, clusterSpacing * 0.5);
        }

        return Math.max(120, clusterSpacing * 0.55);
      })
      .strength((link) => (link.isReciprocal ? 0.9 : 0.75));

    const simulation = d3
      .forceSimulation<NetworkNode>(nodes)
      .force('link', linkForce)
      .force(
        'charge',
        d3
          .forceManyBody()
          .strength(expandedHubIds.length > 0 ? -520 : nodes.length > 12 ? -420 : -300)
      )
      .force('center', d3.forceCenter(centerX, centerY))
      .force(
        'clusterX',
        d3
          .forceX<NetworkNode>((node) => getAnchor(node).x)
          .strength((node) => (node.isCurrentUser ? 0.12 : node.clusterAnchorId ? 0.2 : 0.1))
      )
      .force(
        'clusterY',
        d3
          .forceY<NetworkNode>((node) => getAnchor(node).y)
          .strength((node) => (node.isCurrentUser ? 0.12 : node.clusterAnchorId ? 0.2 : 0.1))
      )
      .force(
        'collision',
        d3.forceCollide<NetworkNode>().radius((d) => getNodeRadius(d) + (hasSecondRing ? 16 : 10))
      );

    const linkSelection = linkGroup
      .selectAll<SVGLineElement, NetworkLink>('line')
      .data(links, (d: NetworkLink) => d.id)
      .join('line')
      .attr('stroke', (d) => getLinkColor(d))
      .attr('stroke-width', 2.2)
      .attr('stroke-opacity', 0.9)
      .attr('stroke-linecap', 'round')
      .attr('marker-end', (d) => `url(#${getMarkerId(getLinkColor(d), 'end')})`)
      .attr('marker-start', (d) =>
        d.isReciprocal ? `url(#${getMarkerId(getLinkColor(d), 'start')})` : null
      )
      .style('cursor', 'pointer')
      .on('mousemove', (event, d) => showLinkTooltip(event, d))
      .on('mouseleave', () => setTooltip(null));

    const applyHoverState = (element: SVGGElement, node: NetworkNode, isHovered: boolean) => {
      if (node.isCurrentUser) {
        return;
      }

      const selection = d3.select(element);
      selection
        .select<SVGGElement>('g.node-visual')
        .attr('transform', isHovered ? 'scale(1.05)' : 'scale(1)');
      selection
        .select<SVGCircleElement>('circle.node-ring')
        .attr('stroke', isHovered ? '#f97316' : '#e2e8f0')
        .attr('stroke-width', isHovered ? 2.6 : 1.4);
    };

    const nodeSelection = nodeGroup
      .selectAll<SVGGElement, NetworkNode>('g')
      .data(nodes, (d: NetworkNode) => d.id)
      .join('g')
      .style('cursor', 'pointer')
      .on('click', (_, d) => {
        toggleEndorserNetwork(d);
      })
      .on('mouseenter', (event, d) => {
        applyHoverState(event.currentTarget as SVGGElement, d, true);
      })
      .on('mousemove', (event, d) => showNodeTooltip(event, d))
      .on('mouseleave', (event, d) => {
        applyHoverState(event.currentTarget as SVGGElement, d, false);
        setTooltip(null);
      });

    const dragBehavior = d3
      .drag<SVGGElement, NetworkNode>()
      .on('start', (event, d) => {
        if (!event.active) {
          simulation.alphaTarget(0.15).restart();
        }
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) {
          simulation.alphaTarget(0);
        }
        d.fx = null;
        d.fy = null;
      });

    (nodeSelection as d3.Selection<SVGGElement, NetworkNode, SVGGElement, unknown>).call(
      dragBehavior
    );

    const nodeVisual = nodeSelection.append('g').attr('class', 'node-visual');

    nodeVisual
      .append('circle')
      .attr('r', (d) => getNodeRadius(d))
      .attr('fill', (d) => d.placeholderColor);

    nodeVisual
      .append('text')
      .text((d) => d.initials)
      .attr('font-size', (d) => Math.max(9, getNodeRadius(d) * 0.95))
      .attr('font-weight', 600)
      .attr('fill', (d) => d.placeholderTextColor)
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central')
      .attr('pointer-events', 'none');

    nodeVisual
      .filter((d) => Boolean(d.imageUrl))
      .append('image')
      .attr('href', (d) => d.imageUrl || '')
      .attr('width', (d) => getNodeRadius(d) * 2)
      .attr('height', (d) => getNodeRadius(d) * 2)
      .attr('x', (d) => -getNodeRadius(d))
      .attr('y', (d) => -getNodeRadius(d))
      .attr('clip-path', (d) => `url(#clip-${d.id})`)
      .attr('preserveAspectRatio', 'xMidYMid slice')
      .attr('pointer-events', 'none');

    nodeVisual
      .append('circle')
      .attr('r', (d) => getNodeRadius(d))
      .attr('fill', 'none')
      .attr('stroke', (d) => (d.isCurrentUser ? '#f59e0b' : '#e2e8f0'))
      .attr('stroke-width', (d) => (d.isCurrentUser ? 3 : 1.4))
      .attr('class', 'node-ring');

    simulation.on('tick', () => {
      linkSelection
        .attr('x1', (d) => {
          const source = d.source as NetworkNode;
          const target = d.target as NetworkNode;
          const dx = (target.x ?? 0) - (source.x ?? 0);
          const dy = (target.y ?? 0) - (source.y ?? 0);
          const distance = Math.hypot(dx, dy) || 1;
          const sourceRadius = getNodeRadius(source) + 2;
          return (source.x ?? 0) + (dx / distance) * sourceRadius;
        })
        .attr('y1', (d) => {
          const source = d.source as NetworkNode;
          const target = d.target as NetworkNode;
          const dx = (target.x ?? 0) - (source.x ?? 0);
          const dy = (target.y ?? 0) - (source.y ?? 0);
          const distance = Math.hypot(dx, dy) || 1;
          const sourceRadius = getNodeRadius(source) + 2;
          return (source.y ?? 0) + (dy / distance) * sourceRadius;
        })
        .attr('x2', (d) => {
          const source = d.source as NetworkNode;
          const target = d.target as NetworkNode;
          const dx = (target.x ?? 0) - (source.x ?? 0);
          const dy = (target.y ?? 0) - (source.y ?? 0);
          const distance = Math.hypot(dx, dy) || 1;
          const targetRadius = getNodeRadius(target) + 2;
          return (target.x ?? 0) - (dx / distance) * targetRadius;
        })
        .attr('y2', (d) => {
          const source = d.source as NetworkNode;
          const target = d.target as NetworkNode;
          const dx = (target.x ?? 0) - (source.x ?? 0);
          const dy = (target.y ?? 0) - (source.y ?? 0);
          const distance = Math.hypot(dx, dy) || 1;
          const targetRadius = getNodeRadius(target) + 2;
          return (target.y ?? 0) - (dy / distance) * targetRadius;
        });

      nodeSelection.attr('transform', (d) => `translate(${d.x ?? 0}, ${d.y ?? 0})`);
    });

    return () => {
      simulation.stop();
    };
  }, [
    currentAuthor.id,
    dimensions.height,
    dimensions.width,
    getNodeRadius,
    links,
    nodes,
    showLinkTooltip,
    showNodeTooltip,
    toggleEndorserNetwork,
  ]);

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
        {tooltip && (
          <div
            className="pointer-events-none absolute z-10 max-w-[260px] rounded-lg border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur-sm"
            style={{ left: tooltip.x, top: tooltip.y }}
          >
            <div className="text-sm font-semibold text-gray-900">{tooltip.title}</div>
            {tooltip.lines.map((line, index) => (
              <div key={`${line}-${index}`} className="mt-1 text-xs text-gray-600">
                {line}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="text-xs text-gray-500">
        Hover for relationship details. Click a node to expand or collapse their network. Drag nodes
        to adjust the layout.
      </div>
    </div>
  );
}
