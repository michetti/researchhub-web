import { useMemo } from 'react';
import type { EndorsementRecord } from '@/services/endorsement.service';
import type { AuthorProfile } from '@/types/authorProfile';
import { buildNetworkGraphData } from './utils';

interface UseEndorsementGraphParams {
  endorsements: EndorsementRecord[];
  currentAuthor: AuthorProfile;
  centerEndorsements: number;
  expandedByAuthorId: Record<number, EndorsementRecord[]>;
}

export function useEndorsementGraph({
  endorsements,
  currentAuthor,
  centerEndorsements,
  expandedByAuthorId,
}: UseEndorsementGraphParams) {
  return useMemo(
    () =>
      buildNetworkGraphData({
        endorsements,
        currentAuthor,
        centerEndorsements,
        expandedByAuthorId,
      }),
    [centerEndorsements, currentAuthor, endorsements, expandedByAuthorId]
  );
}
