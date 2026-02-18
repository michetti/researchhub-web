import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';
import * as d3 from 'd3';
import { END_MARKER_ID, LINK_COLOR, START_MARKER_ID } from './constants';
import {
  appendArrowMarkers,
  getTrimmedLinkCoordinates,
  type NetworkLink,
  type NetworkNode,
} from './utils';

interface UseEndorsementNetworkSimulationParams {
  svgRef: RefObject<SVGSVGElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  zoomTransformRef: MutableRefObject<d3.ZoomTransform>;
  dimensions: { width: number; height: number };
  nodes: NetworkNode[];
  links: NetworkLink[];
  getNodeRadius: (node: NetworkNode) => number;
  onLinkMouseMove: (event: MouseEvent, link: NetworkLink) => void;
  onNodeMouseMove: (event: MouseEvent, node: NetworkNode) => void;
  onNodeClick: (node: NetworkNode) => void;
  onTooltipHide: () => void;
  expandedAuthorIds: number[];
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_FIT_PADDING = 36;
const ZOOM_FIT_ANIMATION_MS = 380;
const ZOOM_FIT_SCALE_EPSILON = 0.015;
const ZOOM_FIT_TRANSLATE_EPSILON = 1;

const DIRECT_RADIUS_MIN = 115;
const DIRECT_RADIUS_MAX = 215;
const DIRECT_RADIUS_FACTOR = 0.27;
const EXPANDED_PUSH_BASE_MIN = 70;
const EXPANDED_PUSH_BASE_MAX = 110;
const EXPANDED_PUSH_FACTOR = 0.34;
const EXPANDED_PUSH_PER_CHILD = 8;
const EXPANDED_PUSH_CHILD_CAP = 120;

const CHILD_PER_ROW = 3;
const CHILD_BASE_OUTWARD_OFFSET = 120;
const CHILD_ROW_GAP = 86;
const CHILD_COLUMN_GAP = 74;

type Point = { x: number; y: number };

function buildAnchorPositions(
  nodes: NetworkNode[],
  links: NetworkLink[],
  dimensions: { width: number; height: number }
) {
  const centerX = dimensions.width / 2;
  const centerY = dimensions.height / 2;
  const baseSpan = Math.min(dimensions.width, dimensions.height);
  const anchorByNodeId = new Map<string, Point>();

  const currentNode = nodes.find((node) => node.isCurrentUser);
  if (currentNode) {
    anchorByNodeId.set(currentNode.id, { x: centerX, y: centerY });
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const secondLevelByHubId = new Map<number, NetworkNode[]>();
  for (const node of nodes) {
    if (node.depth < 2 || !node.clusterAnchorId) {
      continue;
    }

    const existing = secondLevelByHubId.get(node.clusterAnchorId);
    if (existing) {
      existing.push(node);
    } else {
      secondLevelByHubId.set(node.clusterAnchorId, [node]);
    }
  }

  const directNodes = nodes
    .filter((node) => !node.isCurrentUser && node.depth === 1)
    .sort((a, b) => a.authorId - b.authorId);

  if (directNodes.length > 0) {
    const expandedIncomingCountByHubId = new Map<number, number>();
    for (const node of nodes) {
      if (!node.isCurrentUser && node.depth === 1) {
        expandedIncomingCountByHubId.set(node.authorId, 0);
      }
    }

    // Count inbound expanded links per hub, including links from already-visible direct nodes.
    // This ensures expansion remains visually obvious even when no new depth-2 nodes are added.
    for (const link of links) {
      const source =
        typeof link.source === 'string' ? nodeById.get(link.source) : (link.source as NetworkNode);
      const target =
        typeof link.target === 'string' ? nodeById.get(link.target) : (link.target as NetworkNode);

      if (!source || !target || target.isCurrentUser) {
        continue;
      }

      expandedIncomingCountByHubId.set(
        target.authorId,
        (expandedIncomingCountByHubId.get(target.authorId) ?? 0) + 1
      );
    }

    const expandedHubIds = new Set<number>([
      ...secondLevelByHubId.keys(),
      ...Array.from(expandedIncomingCountByHubId.entries())
        .filter(([, count]) => count > 0)
        .map(([hubId]) => hubId),
    ]);
    const directRadius = Math.min(
      DIRECT_RADIUS_MAX,
      Math.max(DIRECT_RADIUS_MIN, baseSpan * DIRECT_RADIUS_FACTOR)
    );
    const baseExpandedPushOut = Math.min(
      EXPANDED_PUSH_BASE_MAX,
      Math.max(EXPANDED_PUSH_BASE_MIN, directRadius * EXPANDED_PUSH_FACTOR)
    );
    const directAngleByAuthorId = new Map<number, number>();

    directNodes.forEach((node, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / directNodes.length;
      const childCount = expandedIncomingCountByHubId.get(node.authorId) ?? 0;
      const clusterPushOut = Math.min(
        EXPANDED_PUSH_CHILD_CAP,
        childCount * EXPANDED_PUSH_PER_CHILD
      );
      const radius =
        directRadius +
        (expandedHubIds.has(node.authorId) ? baseExpandedPushOut + clusterPushOut : 0);

      const x = centerX + Math.cos(angle) * radius;
      const y = centerY + Math.sin(angle) * radius;
      anchorByNodeId.set(node.id, { x, y });
      directAngleByAuthorId.set(node.authorId, angle);
    });

    for (const [hubId, childNodes] of secondLevelByHubId.entries()) {
      const hubNode = nodes.find((node) => node.authorId === hubId);
      if (!hubNode) {
        continue;
      }

      const hubAnchor = anchorByNodeId.get(hubNode.id);
      if (!hubAnchor) {
        continue;
      }

      const sortedChildren = [...childNodes].sort((a, b) => a.authorId - b.authorId);
      const count = sortedChildren.length;
      if (count === 0) {
        continue;
      }

      const inferredHubAngle = Math.atan2(hubAnchor.y - centerY, hubAnchor.x - centerX);
      const hubAngle =
        directAngleByAuthorId.get(hubId) ??
        (Number.isFinite(inferredHubAngle) ? inferredHubAngle : -Math.PI / 2);

      const outwardX = Math.cos(hubAngle);
      const outwardY = Math.sin(hubAngle);
      const tangentX = -outwardY;
      const tangentY = outwardX;

      sortedChildren.forEach((node, index) => {
        const row = Math.floor(index / CHILD_PER_ROW);
        const column = index % CHILD_PER_ROW;
        const rowStart = row * CHILD_PER_ROW;
        const rowCount = Math.min(CHILD_PER_ROW, count - rowStart);
        const centeredColumn = column - (rowCount - 1) / 2;

        const outwardOffset = CHILD_BASE_OUTWARD_OFFSET + row * CHILD_ROW_GAP;
        const tangentOffset = centeredColumn * CHILD_COLUMN_GAP;

        const x = hubAnchor.x + outwardX * outwardOffset + tangentX * tangentOffset;
        const y = hubAnchor.y + outwardY * outwardOffset + tangentY * tangentOffset;
        anchorByNodeId.set(node.id, { x, y });
      });
    }
  }

  for (const node of nodes) {
    if (!anchorByNodeId.has(node.id)) {
      anchorByNodeId.set(node.id, { x: centerX, y: centerY });
    }
  }

  return anchorByNodeId;
}

function getZoomToFitTransform(
  nodes: NetworkNode[],
  dimensions: { width: number; height: number },
  getNodeRadius: (node: NetworkNode) => number
) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const node of nodes) {
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      continue;
    }

    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const radius = getNodeRadius(node) + 16;
    minX = Math.min(minX, x - radius);
    minY = Math.min(minY, y - radius);
    maxX = Math.max(maxX, x + radius);
    maxY = Math.max(maxY, y + radius);
  }

  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    return d3.zoomIdentity;
  }

  const boundsWidth = Math.max(1, maxX - minX);
  const boundsHeight = Math.max(1, maxY - minY);
  const viewportWidth = Math.max(1, dimensions.width - ZOOM_FIT_PADDING * 2);
  const viewportHeight = Math.max(1, dimensions.height - ZOOM_FIT_PADDING * 2);
  const fittedScale = Math.min(viewportWidth / boundsWidth, viewportHeight / boundsHeight);
  const scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fittedScale));

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const translateX = dimensions.width / 2 - centerX * scale;
  const translateY = dimensions.height / 2 - centerY * scale;

  return d3.zoomIdentity.translate(translateX, translateY).scale(scale);
}

function shouldAnimateZoom(from: d3.ZoomTransform, to: d3.ZoomTransform) {
  const scaleDelta = Math.abs(from.k - to.k);
  const translateXDelta = Math.abs(from.x - to.x);
  const translateYDelta = Math.abs(from.y - to.y);

  return (
    scaleDelta > ZOOM_FIT_SCALE_EPSILON ||
    translateXDelta > ZOOM_FIT_TRANSLATE_EPSILON ||
    translateYDelta > ZOOM_FIT_TRANSLATE_EPSILON
  );
}

export function useEndorsementNetworkSimulation({
  svgRef,
  containerRef,
  zoomTransformRef,
  dimensions,
  nodes,
  links,
  getNodeRadius,
  onLinkMouseMove,
  onNodeMouseMove,
  onNodeClick,
  onTooltipHide,
  expandedAuthorIds,
}: UseEndorsementNetworkSimulationParams) {
  const positionCacheRef = useRef<Map<string, Point>>(new Map());

  useEffect(() => {
    if (
      !svgRef.current ||
      !containerRef.current ||
      dimensions.width === 0 ||
      dimensions.height === 0
    ) {
      return;
    }

    const centerX = dimensions.width / 2;
    const centerY = dimensions.height / 2;
    const anchorByNodeId = buildAnchorPositions(nodes, links, dimensions);

    const activeNodeIds = new Set(nodes.map((node) => node.id));
    for (const cachedNodeId of positionCacheRef.current.keys()) {
      if (!activeNodeIds.has(cachedNodeId)) {
        positionCacheRef.current.delete(cachedNodeId);
      }
    }

    for (const node of nodes) {
      const anchor = anchorByNodeId.get(node.id) ?? { x: centerX, y: centerY };
      const cachedPosition = positionCacheRef.current.get(node.id);

      if (
        cachedPosition &&
        Number.isFinite(cachedPosition.x) &&
        Number.isFinite(cachedPosition.y)
      ) {
        node.x = cachedPosition.x;
        node.y = cachedPosition.y;
      } else {
        node.x = anchor.x + (node.isCurrentUser ? 0 : (Math.random() - 0.5) * 16);
        node.y = anchor.y + (node.isCurrentUser ? 0 : (Math.random() - 0.5) * 16);
      }

      if (node.isCurrentUser) {
        node.x = centerX;
        node.y = centerY;
      }

      positionCacheRef.current.set(node.id, { x: node.x ?? anchor.x, y: node.y ?? anchor.y });
    }

    let isDisposed = false;
    const svg = d3.select<SVGSVGElement, unknown>(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${dimensions.width} ${dimensions.height}`);

    const defs = svg.append('defs');
    const graphGroup = svg.append('g').attr('class', 'graph-layer');
    const linkGroup = graphGroup.append('g');
    const nodeGroup = graphGroup.append('g');

    const previousTransform = zoomTransformRef.current ?? d3.zoomIdentity;
    graphGroup.attr('transform', previousTransform.toString());

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([MIN_ZOOM, MAX_ZOOM])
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
    svg.call(zoomBehavior.transform, previousTransform);
    const applyZoomToFit = (duration = ZOOM_FIT_ANIMATION_MS) => {
      if (isDisposed) {
        return;
      }

      const currentTransform = zoomTransformRef.current ?? previousTransform;
      const fitTransform = getZoomToFitTransform(nodes, dimensions, getNodeRadius);
      if (shouldAnimateZoom(currentTransform, fitTransform)) {
        svg
          .transition()
          .duration(duration)
          .ease(d3.easeCubicOut)
          .call(zoomBehavior.transform, fitTransform);
      } else {
        svg.call(zoomBehavior.transform, fitTransform);
      }
    };

    applyZoomToFit();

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

    appendArrowMarkers(defs);

    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const expandedAuthorIdSet = new Set(expandedAuthorIds);
    const resolveEndpoint = (endpoint: string | NetworkNode) =>
      typeof endpoint === 'string' ? nodeById.get(endpoint) : endpoint;
    const isExpandedNode = (node: NetworkNode) => expandedAuthorIdSet.has(node.authorId);
    const getRingStroke = (node: NetworkNode, isHovered: boolean) => {
      if (node.isCurrentUser) {
        return '#f59e0b';
      }
      return isHovered || isExpandedNode(node) ? '#f97316' : '#e2e8f0';
    };
    const getRingWidth = (node: NetworkNode, isHovered: boolean) => {
      if (node.isCurrentUser) {
        return 3;
      }
      return isHovered || isExpandedNode(node) ? 2.6 : 1.4;
    };

    const linkSelection = linkGroup
      .selectAll<SVGLineElement, NetworkLink>('line')
      .data(links, (d: NetworkLink) => d.id)
      .join('line')
      .attr('stroke', LINK_COLOR)
      .attr('stroke-width', 2.2)
      .attr('stroke-opacity', 0.9)
      .attr('stroke-linecap', 'round')
      .attr('marker-end', `url(#${END_MARKER_ID})`)
      .attr('marker-start', (d) => (d.isReciprocal ? `url(#${START_MARKER_ID})` : null))
      .style('cursor', 'pointer')
      .on('mousemove', (event, d) => onLinkMouseMove(event, d))
      .on('mouseleave', () => onTooltipHide());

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
        .attr('stroke', getRingStroke(node, isHovered))
        .attr('stroke-width', getRingWidth(node, isHovered));
    };

    const nodeSelection = nodeGroup
      .selectAll<SVGGElement, NetworkNode>('g')
      .data(nodes, (d: NetworkNode) => d.id)
      .join('g')
      .style('cursor', 'pointer')
      .on('click', (_, d) => {
        onNodeClick(d);
      })
      .on('mouseenter', (event, d) => {
        applyHoverState(event.currentTarget as SVGGElement, d, true);
      })
      .on('mousemove', (event, d) => onNodeMouseMove(event, d))
      .on('mouseleave', (event, d) => {
        applyHoverState(event.currentTarget as SVGGElement, d, false);
        onTooltipHide();
      });

    const simulation = d3
      .forceSimulation<NetworkNode>(nodes)
      .alpha(0.35)
      .alphaDecay(0.06)
      .force(
        'link',
        d3
          .forceLink<NetworkNode, NetworkLink>(links)
          .id((d) => d.id)
          .distance((link) => {
            const source = resolveEndpoint(link.source as string | NetworkNode);
            const target = resolveEndpoint(link.target as string | NetworkNode);

            if (!source || !target) {
              return 120;
            }

            if (source.isCurrentUser || target.isCurrentUser) {
              return 130;
            }

            if (source.depth >= 2 || target.depth >= 2) {
              return 95;
            }

            return 120;
          })
          .strength((link) => (link.isReciprocal ? 0.55 : 0.45))
      )
      .force('charge', d3.forceManyBody<NetworkNode>().strength(-58))
      .force(
        'collision',
        d3.forceCollide<NetworkNode>().radius((d) => getNodeRadius(d) + 12)
      )
      .force(
        'anchorX',
        d3
          .forceX<NetworkNode>((node) => anchorByNodeId.get(node.id)?.x ?? centerX)
          .strength((node) => (node.isCurrentUser ? 1 : node.depth === 1 ? 0.28 : 0.16))
      )
      .force(
        'anchorY',
        d3
          .forceY<NetworkNode>((node) => anchorByNodeId.get(node.id)?.y ?? centerY)
          .strength((node) => (node.isCurrentUser ? 1 : node.depth === 1 ? 0.28 : 0.16))
      );

    const centerNode = nodes.find((node) => node.isCurrentUser);
    if (centerNode) {
      centerNode.fx = centerX;
      centerNode.fy = centerY;
    }

    const dragBehavior = d3
      .drag<SVGGElement, NetworkNode>()
      .on('start', (event, d) => {
        if (d.isCurrentUser) {
          return;
        }

        if (!event.active) {
          simulation.alphaTarget(0.2).restart();
        }

        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        if (d.isCurrentUser) {
          return;
        }

        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (d.isCurrentUser) {
          return;
        }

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
      .attr('stroke', (d) => getRingStroke(d, false))
      .attr('stroke-width', (d) => getRingWidth(d, false))
      .attr('class', 'node-ring');

    const renderFrame = () => {
      linkSelection.each(function (d) {
        const source = resolveEndpoint(d.source as string | NetworkNode);
        const target = resolveEndpoint(d.target as string | NetworkNode);

        if (!source || !target) {
          d3.select(this)
            .attr('x1', centerX)
            .attr('y1', centerY)
            .attr('x2', centerX)
            .attr('y2', centerY);
          return;
        }

        const { x1, y1, x2, y2 } = getTrimmedLinkCoordinates(source, target, getNodeRadius);
        d3.select(this).attr('x1', x1).attr('y1', y1).attr('x2', x2).attr('y2', y2);
      });

      nodeSelection.attr('transform', (d) => `translate(${d.x ?? centerX}, ${d.y ?? centerY})`);

      for (const node of nodes) {
        if (Number.isFinite(node.x) && Number.isFinite(node.y)) {
          positionCacheRef.current.set(node.id, { x: node.x ?? centerX, y: node.y ?? centerY });
        }
      }
    };

    simulation.on('tick', renderFrame);
    simulation.on('end', () => {
      // Run a final fit after forces settle to avoid off-center framing.
      applyZoomToFit(260);
    });
    renderFrame();

    return () => {
      isDisposed = true;
      simulation.stop();
      svg.interrupt();
    };
  }, [
    containerRef,
    dimensions.height,
    dimensions.width,
    getNodeRadius,
    links,
    nodes,
    onLinkMouseMove,
    onNodeClick,
    onNodeMouseMove,
    onTooltipHide,
    expandedAuthorIds,
    svgRef,
    zoomTransformRef,
  ]);
}
