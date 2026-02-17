import { useEffect, type MutableRefObject, type RefObject } from 'react';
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
}: UseEndorsementNetworkSimulationParams) {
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

    appendArrowMarkers(defs);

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
    const defaultAnchor = { x: centerAnchorX, y: centerAnchorY };
    const clusterAnchors = new Map<number, { x: number; y: number }>();

    expandedHubIds.forEach((id, index) => {
      const side = index % 2 === 0 ? -1 : 1;
      const distance = clusterSpacing * (Math.floor(index / 2) + 1);
      const x = centerAnchorX + side * distance;
      const y = centerAnchorY + (index % 2 === 0 ? -30 : 30);
      clusterAnchors.set(id, { x, y });
    });

    const getAnchor = (node: NetworkNode) =>
      (node.clusterAnchorId && clusterAnchors.get(node.clusterAnchorId)) || defaultAnchor;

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
        .attr('stroke', isHovered ? '#f97316' : '#e2e8f0')
        .attr('stroke-width', isHovered ? 2.6 : 1.4);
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
      linkSelection.each(function (d) {
        const { x1, y1, x2, y2 } = getTrimmedLinkCoordinates(
          d.source as NetworkNode,
          d.target as NetworkNode,
          getNodeRadius
        );

        d3.select(this).attr('x1', x1).attr('y1', y1).attr('x2', x2).attr('y2', y2);
      });

      nodeSelection.attr('transform', (d) => `translate(${d.x ?? 0}, ${d.y ?? 0})`);
    });

    return () => {
      simulation.stop();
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
    svgRef,
    zoomTransformRef,
  ]);
}
