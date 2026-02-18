'use client';

import { FC } from 'react';
import Link from 'next/link';
import { AvatarStack } from './AvatarStack';
import { useEndorsements } from '@/hooks/useEndorsements';
import { getSingularLabel } from '@/utils/stringUtils';

interface AuthorEndorsersProps {
  userId?: number;
  authorId?: number;
  disableTooltip?: boolean;
  maxItems?: number;
  size?: 'xxxs' | 'xxs' | 'xs' | 'sm' | 'md';
  spacing?: number;
  className?: string;
  ringColorClass?: string;
}

export const AuthorEndorsers: FC<AuthorEndorsersProps> = ({
  userId,
  authorId,
  disableTooltip = false,
  maxItems = 3,
  size = 'sm',
  spacing = -8,
  className = '',
  ringColorClass = 'ring-gray-50',
}) => {
  const { endorsements, totalCount: endorsementsCount } = useEndorsements({
    userId,
    enabled: !!userId,
  });

  if (!endorsementsCount || endorsementsCount === 0) {
    return null;
  }

  const label = endorsementsCount === 1 ? getSingularLabel('Endorsers') : 'Endorsers';
  const labelText = `${endorsementsCount} ${label}`;
  const endorsementsHref = authorId ? `/author/${authorId}?tab=endorsements` : null;

  return (
    <div className={className}>
      <div className="inline-flex items-center gap-2">
        <AvatarStack
          items={endorsements.slice(0, maxItems).map((endorsement) => ({
            src: endorsement.endorserAuthor?.profileImage || '',
            alt:
              `${endorsement.endorserAuthor?.firstName || ''} ${endorsement.endorserAuthor?.lastName || ''}`.trim() ||
              'Unknown author',
            tooltip:
              `${endorsement.endorserAuthor?.firstName || ''} ${endorsement.endorserAuthor?.lastName || ''}`.trim() ||
              'Unknown author',
            authorId: endorsement.endorserAuthor?.id,
          }))}
          size={size}
          maxItems={maxItems}
          spacing={spacing}
          disableTooltip={disableTooltip}
          showExtraCount={true}
          totalItemsCount={endorsementsCount}
          extraCountLabel="Endorsers"
          showLabel={false}
          ringColorClass={ringColorClass}
        />
        {endorsementsHref ? (
          <Link
            href={endorsementsHref}
            replace
            scroll={false}
            className="text-sm text-gray-600 whitespace-nowrap lowercase hover:text-gray-800"
          >
            {labelText}
          </Link>
        ) : (
          <span className="text-sm text-gray-600 whitespace-nowrap lowercase cursor-default">
            {labelText}
          </span>
        )}
      </div>
    </div>
  );
};
