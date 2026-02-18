import * as d3 from 'd3';
import type { EndorsementAuthor, EndorsementRecord } from '@/services/endorsement.service';
import type { AuthorProfile } from '@/types/authorProfile';
import {
  AVATAR_BG_COLOR,
  AVATAR_TEXT_COLOR,
  END_MARKER_ID,
  LINK_COLOR,
  MAX_TOOLTIP_ANECDOTE_LENGTH,
  START_MARKER_ID,
} from './constants';

export type NetworkNode = d3.SimulationNodeDatum & {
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

export type NetworkLink = d3.SimulationLinkDatum<NetworkNode> & {
  id: string;
  qualifier?: string;
  anecdote?: string;
  createdDate: string;
  endorserName: string;
  isReciprocal: boolean;
};

const getInitials = (name: string) => {
  const parts = name.trim().split(' ').filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

const getDisplayName = (
  firstName?: string | null,
  lastName?: string | null,
  fallback = 'Unknown author'
) => `${firstName || ''} ${lastName || ''}`.trim() || fallback;

const getEndorserName = (author?: EndorsementAuthor) =>
  getDisplayName(author?.firstName, author?.lastName, 'Unknown author');

const createNetworkNode = ({
  authorId,
  userId,
  label,
  isCurrentUser,
  depth,
  clusterAnchorId,
  endorsementsCount,
  endorsementsReceivedCount,
  profileUrl,
  imageUrl,
}: {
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
}): NetworkNode => {
  return {
    id: `author-${authorId}`,
    authorId,
    userId,
    label,
    isCurrentUser,
    depth,
    clusterAnchorId,
    endorsementsCount,
    endorsementsReceivedCount,
    profileUrl,
    imageUrl: imageUrl || null,
    initials: getInitials(label),
    placeholderColor: AVATAR_BG_COLOR,
    placeholderTextColor: AVATAR_TEXT_COLOR,
  };
};

const updateNodeCounts = (node: NetworkNode, endorsementsReceivedCount: number) => {
  node.endorsementsCount += 1;
  node.endorsementsReceivedCount = Math.max(
    node.endorsementsReceivedCount,
    endorsementsReceivedCount
  );
};

const createNetworkLink = ({
  endorsement,
  sourceId,
  targetId,
  endorserName,
}: {
  endorsement: EndorsementRecord;
  sourceId: string;
  targetId: string;
  endorserName: string;
}): NetworkLink => ({
  id: `endorsement-${endorsement.id}`,
  source: sourceId,
  target: targetId,
  qualifier: endorsement.qualifier,
  anecdote: endorsement.anecdote,
  createdDate: endorsement.createdDate,
  endorserName,
  isReciprocal: endorsement.isReciprocal ?? false,
});

export const getAnecdoteTooltipLine = (anecdote?: string) => {
  const trimmedAnecdote = anecdote?.trim();
  if (!trimmedAnecdote) {
    return null;
  }

  const truncatedAnecdote =
    trimmedAnecdote.length > MAX_TOOLTIP_ANECDOTE_LENGTH
      ? `${trimmedAnecdote.slice(0, MAX_TOOLTIP_ANECDOTE_LENGTH).trim()}...`
      : trimmedAnecdote;

  return `Anecdote: ${truncatedAnecdote}`;
};

export const appendArrowMarkers = (
  defs: d3.Selection<SVGDefsElement, unknown, null, undefined>
) => {
  const markerConfig = [
    { id: END_MARKER_ID, orient: 'auto' as const },
    { id: START_MARKER_ID, orient: 'auto-start-reverse' as const },
  ];

  const markers = defs
    .selectAll<SVGMarkerElement, (typeof markerConfig)[number]>('marker')
    .data(markerConfig, (d) => d.id)
    .join('marker')
    .attr('id', (d) => d.id)
    .attr('viewBox', '0 0 10 10')
    .attr('markerWidth', 8)
    .attr('markerHeight', 8)
    .attr('refX', 10)
    .attr('refY', 5)
    .attr('orient', (d) => d.orient)
    .attr('markerUnits', 'userSpaceOnUse');

  markers
    .selectAll<SVGPathElement, (typeof markerConfig)[number]>('path')
    .data((d) => [d])
    .join('path')
    .attr('d', 'M0,0 L10,5 L0,10 L2,5 Z')
    .attr('fill', LINK_COLOR);
};

export const getTrimmedLinkCoordinates = (
  source: NetworkNode,
  target: NetworkNode,
  getNodeRadius: (node: NetworkNode) => number
) => {
  const sourceX = source.x ?? 0;
  const sourceY = source.y ?? 0;
  const targetX = target.x ?? 0;
  const targetY = target.y ?? 0;
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const distance = Math.hypot(dx, dy) || 1;
  const unitX = dx / distance;
  const unitY = dy / distance;
  const sourceRadius = getNodeRadius(source) + 2;
  const targetRadius = getNodeRadius(target) + 2;

  return {
    x1: sourceX + unitX * sourceRadius,
    y1: sourceY + unitY * sourceRadius,
    x2: targetX - unitX * targetRadius,
    y2: targetY - unitY * targetRadius,
  };
};

export const buildNetworkGraphData = ({
  endorsements,
  currentAuthor,
  centerEndorsements,
  expandedByAuthorId,
}: {
  endorsements: EndorsementRecord[];
  currentAuthor: AuthorProfile;
  centerEndorsements: number;
  expandedByAuthorId: Record<number, EndorsementRecord[]>;
}) => {
  const nodeMap = new Map<number, NetworkNode>();
  const linkBySourceId: Record<string, NetworkLink> = {};
  const links: NetworkLink[] = [];

  const currentLabel =
    currentAuthor.fullName?.trim() ||
    getDisplayName(currentAuthor.firstName, currentAuthor.lastName, 'Current user');
  const currentProfileUrl = currentAuthor.profileUrl || `/author/${currentAuthor.id}`;

  const currentNode = createNetworkNode({
    authorId: currentAuthor.id,
    userId: currentAuthor.userId,
    label: currentLabel,
    isCurrentUser: true,
    depth: 0,
    endorsementsCount: endorsements.length,
    endorsementsReceivedCount: centerEndorsements,
    profileUrl: currentProfileUrl,
    imageUrl: currentAuthor.profileImage || null,
  });

  nodeMap.set(currentAuthor.id, currentNode);

  for (const endorsement of endorsements) {
    const author = endorsement.endorserAuthor;
    if (!author?.id) {
      continue;
    }

    const nodeId = `author-${author.id}`;
    const endorsedByCount = endorsement.endorserInDegree ?? 0;
    const isExpandedHub = Boolean(expandedByAuthorId[author.id]);
    const label = getEndorserName(author);
    const existingNode = nodeMap.get(author.id);

    if (existingNode) {
      updateNodeCounts(existingNode, endorsedByCount);
      if (isExpandedHub) {
        existingNode.clusterAnchorId = author.id;
      }
    } else {
      nodeMap.set(
        author.id,
        createNetworkNode({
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
        })
      );
    }

    const link = createNetworkLink({
      endorsement,
      sourceId: nodeId,
      targetId: currentNode.id,
      endorserName: label,
    });

    links.push(link);
    linkBySourceId[nodeId] = link;
  }

  const pendingExpandedEntries = Object.entries(expandedByAuthorId).map(
    ([targetAuthorIdRaw, expandedEndorsements]) => ({
      targetAuthorId: Number(targetAuthorIdRaw),
      expandedEndorsements,
    })
  );

  // Expanded targets can depend on other expanded targets (depth-2 -> depth-3 style expansion).
  // Process entries in passes so child targets are not dropped due numeric object key ordering.
  while (pendingExpandedEntries.length > 0) {
    let progressedThisPass = false;
    const unresolvedEntries: typeof pendingExpandedEntries = [];

    for (const entry of pendingExpandedEntries) {
      const { targetAuthorId, expandedEndorsements } = entry;
      if (!nodeMap.has(targetAuthorId)) {
        unresolvedEntries.push(entry);
        continue;
      }

      const targetNodeId = `author-${targetAuthorId}`;

      for (const endorsement of expandedEndorsements) {
        const author = endorsement.endorserAuthor;
        if (!author?.id) {
          continue;
        }

        const sourceNodeId = `author-${author.id}`;
        const endorsedByCount = endorsement.endorserInDegree ?? 0;
        const label = getEndorserName(author);
        const existingNode = nodeMap.get(author.id);

        if (existingNode) {
          updateNodeCounts(existingNode, endorsedByCount);
          existingNode.depth = Math.min(existingNode.depth, 2);
          if (existingNode.depth > 1 && !existingNode.clusterAnchorId) {
            existingNode.clusterAnchorId = targetAuthorId;
          }
        } else {
          nodeMap.set(
            author.id,
            createNetworkNode({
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
            })
          );
        }

        const link = createNetworkLink({
          endorsement,
          sourceId: sourceNodeId,
          targetId: targetNodeId,
          endorserName: label,
        });

        links.push(link);
        if (!linkBySourceId[sourceNodeId]) {
          linkBySourceId[sourceNodeId] = link;
        }
      }

      progressedThisPass = true;
    }

    if (!progressedThisPass) {
      break;
    }

    pendingExpandedEntries.splice(0, pendingExpandedEntries.length, ...unresolvedEntries);
  }

  const uniqueEndorserCount = new Set(
    endorsements
      .map((endorsement) => endorsement.endorserAuthor?.id)
      .filter((id): id is number => typeof id === 'number')
  ).size;

  return {
    nodes: Array.from(nodeMap.values()),
    links,
    linkBySourceId,
    uniqueEndorserCount,
  };
};
