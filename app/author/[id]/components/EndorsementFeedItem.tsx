'use client';

import { FC, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EndorsementRecord } from '@/services/endorsement.service';
import { useEndorsementQualifiers } from '@/hooks/useEndorsements';
import { cn } from '@/utils/styles';
import { AuthorProfile } from '@/types/authorProfile';
import { formatEndorsementActionText } from '@/utils/endorsementQualifiers';
import { Avatar } from '@/components/ui/Avatar';
import Link from 'next/link';
import { formatTimeAgo } from '@/utils/date';

interface EndorsementFeedItemProps {
  endorsement: EndorsementRecord;
  className?: string;
  authorNameSuffix?: ReactNode;
  headerRightContent?: ReactNode;
}

const toFeedAuthor = (endorsement: EndorsementRecord): AuthorProfile | undefined => {
  if (!endorsement.endorserAuthor) {
    return undefined;
  }

  const { id, firstName, lastName, profileImage } = endorsement.endorserAuthor;
  const fullName = `${firstName} ${lastName}`.trim() || 'Unknown author';

  return {
    id,
    fullName,
    firstName,
    lastName,
    profileImage: profileImage || '',
    profileUrl: `/author/${id}`,
    isClaimed: true,
    isVerified: false,
  };
};

export const EndorsementFeedItem: FC<EndorsementFeedItemProps> = ({
  endorsement,
  className,
  authorNameSuffix,
  headerRightContent,
}) => {
  const { qualifiers: availableQualifiers } = useEndorsementQualifiers();
  const feedAuthor = useMemo(() => toFeedAuthor(endorsement), [endorsement]);
  const authorName = feedAuthor?.fullName || 'Unknown author';
  const anecdoteText = endorsement.anecdote?.trim() ?? '';
  const [isAnecdoteExpanded, setIsAnecdoteExpanded] = useState(false);
  const [canExpandAnecdote, setCanExpandAnecdote] = useState(false);
  const anecdotePreviewRef = useRef<HTMLParagraphElement | null>(null);

  const qualifierLabelMap = useMemo(
    () =>
      availableQualifiers.reduce<Record<string, string>>((acc, qualifier) => {
        acc[qualifier.code] = qualifier.label;
        return acc;
      }, {}),
    [availableQualifiers]
  );
  const actionText = formatEndorsementActionText(endorsement.qualifier, qualifierLabelMap);

  useEffect(() => {
    setIsAnecdoteExpanded(false);
  }, [endorsement.id, anecdoteText]);

  useEffect(() => {
    if (!anecdoteText) {
      setCanExpandAnecdote(false);
      return;
    }

    if (isAnecdoteExpanded) {
      return;
    }

    const previewElement = anecdotePreviewRef.current;
    if (!previewElement) {
      return;
    }

    const updateCanExpand = () => {
      setCanExpandAnecdote(previewElement.scrollWidth > previewElement.clientWidth + 1);
    };

    updateCanExpand();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateCanExpand);
      resizeObserver.observe(previewElement);
    }
    window.addEventListener('resize', updateCanExpand);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateCanExpand);
    };
  }, [anecdoteText, isAnecdoteExpanded]);

  return (
    <div
      id={`endorsement-${endorsement.id}`}
      className={cn(
        'mb-6 space-y-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm',
        className
      )}
    >
      <div className="flex items-start gap-3">
        <Avatar
          src={feedAuthor?.profileImage || ''}
          alt={authorName}
          size="md"
          className={feedAuthor?.id ? 'cursor-pointer' : ''}
          authorId={feedAuthor?.id}
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-h-5 items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-1.5 text-sm leading-5 md:!text-[15px]">
              {feedAuthor?.id ? (
                <Link
                  href={`/author/${feedAuthor.id}`}
                  className="truncate font-semibold hover:text-blue-600"
                >
                  {authorName}
                </Link>
              ) : (
                <span className="truncate font-semibold">{authorName}</span>
              )}
              {authorNameSuffix}
            </div>
            {headerRightContent && (
              <div className="flex items-center gap-2">{headerRightContent}</div>
            )}
          </div>
          <p className="mt-0.5 min-h-5 text-sm leading-5 text-gray-600">
            {actionText}, {formatTimeAgo(endorsement.createdDate)}.
          </p>
        </div>
      </div>

      {anecdoteText && (
        <blockquote className="mt-2 rounded-r-lg border-l-4 border-gray-300 bg-gray-50 px-4 py-3 text-sm italic text-gray-700">
          {isAnecdoteExpanded ? (
            <>
              <p className="break-words">"{anecdoteText}"</p>
              <button
                type="button"
                onClick={() => setIsAnecdoteExpanded(false)}
                className="mt-2 text-xs not-italic font-medium text-blue-600 hover:text-blue-700"
              >
                see less
              </button>
            </>
          ) : (
            <div className="relative">
              <p
                ref={anecdotePreviewRef}
                className="overflow-hidden whitespace-nowrap pr-[5.5rem] text-ellipsis"
              >
                "{anecdoteText}"
              </p>
              {canExpandAnecdote && (
                <button
                  type="button"
                  onClick={() => setIsAnecdoteExpanded(true)}
                  className="absolute right-0 top-0 bg-gray-50 pl-2 text-xs not-italic font-medium text-blue-600 hover:text-blue-700"
                >
                  + see more
                </button>
              )}
            </div>
          )}
        </blockquote>
      )}
    </div>
  );
};
