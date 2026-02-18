'use client';

import { FC, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthorProfile } from '@/types/authorProfile';
import { useInView } from 'react-intersection-observer';
import { useEndorsements, useEndorsementStatus } from '@/hooks/useEndorsements';
import { useUser } from '@/contexts/UserContext';
import { useSearchParams } from 'next/navigation';
import { SearchEmpty } from '@/components/ui/SearchEmpty';
import { Skeleton } from '@/components/ui/Skeleton';
import { EndorsementFeedItem } from './EndorsementFeedItem';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { BaseModal } from '@/components/ui/BaseModal';
import EndorsementNetwork from './EndorsementNetwork';
import { EndorsementStatusCard } from './EndorsementStatusCard';
import { ArrowLeftRight } from 'lucide-react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChartNetwork } from '@fortawesome/pro-light-svg-icons';

interface EndorsementsTabProps {
  userId?: number;
  author: AuthorProfile;
}

export const EndorsementsTab: FC<EndorsementsTabProps> = ({ userId, author }) => {
  const { user: currentUser } = useUser();
  const searchParams = useSearchParams();
  const [isNetworkOpen, setIsNetworkOpen] = useState(false);
  const [highlightedEndorsementId, setHighlightedEndorsementId] = useState<number | null>(null);
  const hasAutoScrolledRef = useRef(false);
  const endorsementsEnabled = !!userId;
  const { ref: loadMoreRef, inView } = useInView({
    threshold: 0,
    rootMargin: '200px',
  });
  const {
    endorsements,
    totalCount,
    error,
    isPending,
    isError,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
  } = useEndorsements({ userId, enabled: endorsementsEnabled });

  const { endorsement: currentUserEndorsement } = useEndorsementStatus({
    endorserUser: currentUser?.id,
    endorsedUser: userId,
    enabled: !!currentUser?.id && !!userId,
    includeEndorserAuthor: true,
  });

  const targetEndorsementId = useMemo(() => {
    const raw = searchParams.get('endorsement');
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }, [searchParams]);

  useEffect(() => {
    if (inView && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [inView, hasNextPage, isFetchingNextPage, fetchNextPage]);

  useEffect(() => {
    hasAutoScrolledRef.current = false;
    setHighlightedEndorsementId(null);
  }, [targetEndorsementId]);

  useEffect(() => {
    if (!endorsementsEnabled || !targetEndorsementId) {
      return;
    }

    const hasTarget = endorsements.some((endorsement) => endorsement.id === targetEndorsementId);

    if (!hasTarget) {
      if (hasNextPage && !isFetchingNextPage && !isPending) {
        fetchNextPage();
      }
      return;
    }

    if (hasAutoScrolledRef.current) {
      return;
    }

    hasAutoScrolledRef.current = true;
    setHighlightedEndorsementId(targetEndorsementId);

    const anchorId = `endorsement-${targetEndorsementId}`;
    window.setTimeout(() => {
      const element = document.getElementById(anchorId);
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  }, [
    endorsements,
    endorsementsEnabled,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPending,
    targetEndorsementId,
  ]);

  const pinnedEndorsement = currentUserEndorsement;
  const hasPinnedEndorsement = !!pinnedEndorsement;
  const remainingEndorsements = hasPinnedEndorsement
    ? endorsements.filter((endorsement) => endorsement.id !== pinnedEndorsement.id)
    : endorsements;
  const canVisualizeNetwork = endorsementsEnabled && totalCount > 0;

  const getReciprocalBadge = (isReciprocal?: boolean) => {
    if (!isReciprocal) {
      return undefined;
    }

    return (
      <Badge variant="primary" size="xs" className="gap-1">
        <ArrowLeftRight className="h-3 w-3" />
        Reciprocal
      </Badge>
    );
  };

  const listContent = (() => {
    if (!endorsementsEnabled) {
      return <SearchEmpty title="No endorsements found." className="mb-10" />;
    }

    if (isPending || isFetching) {
      return (
        <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
          {[...Array(5)].map((_, index) => (
            <div
              key={`endorsement-skeleton-${index}`}
              className="flex items-center gap-3 px-4 py-3"
            >
              <Skeleton className="h-8 w-8 rounded-full" />
              <Skeleton className="h-4 w-40" />
            </div>
          ))}
        </div>
      );
    }

    if (isError && error) {
      return <div>Error: {error.message}</div>;
    }

    if (endorsements.length === 0) {
      return <SearchEmpty title="No endorsements found." className="mb-10" />;
    }

    return (
      <div className="space-y-6">
        {pinnedEndorsement && (
          <EndorsementStatusCard
            endorsement={pinnedEndorsement}
            isPinned={true}
            isSelected={highlightedEndorsementId === pinnedEndorsement.id}
            isReciprocal={pinnedEndorsement.isReciprocal}
            authorNameSuffix={<span className="text-xs font-medium text-gray-500">(You)</span>}
          />
        )}

        {remainingEndorsements.length > 0 && (
          <div className="space-y-4">
            {remainingEndorsements.map((endorsement) => {
              const isSelected = highlightedEndorsementId === endorsement.id;
              return (
                <div key={endorsement.id}>
                  {isSelected ? (
                    <EndorsementStatusCard
                      endorsement={endorsement}
                      isSelected={true}
                      isReciprocal={endorsement.isReciprocal}
                    />
                  ) : (
                    <EndorsementFeedItem
                      endorsement={endorsement}
                      headerRightContent={getReciprocalBadge(endorsement.isReciprocal)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {hasNextPage && (
          <div ref={loadMoreRef} className="h-10 flex items-center justify-center">
            {isFetchingNextPage && <span className="text-sm text-gray-500">Loading more...</span>}
          </div>
        )}
      </div>
    );
  })();

  const networkContent = (() => {
    if (!endorsementsEnabled) {
      return <SearchEmpty title="No endorsements to visualize yet." className="mb-6" />;
    }

    if (isPending || isFetching) {
      return (
        <div className="space-y-4">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-[60vh] w-full rounded-lg md:!h-[65vh]" />
        </div>
      );
    }

    if (isError && error) {
      return <div>Error: {error.message}</div>;
    }

    if (endorsements.length === 0) {
      return <SearchEmpty title="No endorsements to visualize yet." className="mb-6" />;
    }

    return (
      <div className="space-y-4">
        <EndorsementNetwork
          endorsements={endorsements}
          currentAuthor={author}
          totalCount={totalCount}
          containerClassName="h-[calc(60vh+40px)] md:!h-[calc(65vh+40px)]"
          showSummary={false}
        />
      </div>
    );
  })();

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-3 mb-6">
        {canVisualizeNetwork && (
          <Button variant="outlined" size="sm" onClick={() => setIsNetworkOpen(true)}>
            <FontAwesomeIcon icon={faChartNetwork} className="mr-2 h-4 w-4" />
            Visualize network
          </Button>
        )}
      </div>
      {listContent}

      <BaseModal
        isOpen={isNetworkOpen}
        onClose={() => setIsNetworkOpen(false)}
        title="Endorsement network"
        maxWidth="max-w-[96vw]"
        padding="p-4"
        className="md:!h-[85vh] md:!w-[96vw]"
      >
        {networkContent}
      </BaseModal>
    </>
  );
};
