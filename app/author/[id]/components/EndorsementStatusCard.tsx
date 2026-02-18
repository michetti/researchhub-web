'use client';

import { FC, type ReactNode } from 'react';
import type { EndorsementRecord } from '@/services/endorsement.service';
import { EndorsementFeedItem } from './EndorsementFeedItem';
import { Badge } from '@/components/ui/Badge';
import { ArrowLeftRight, Pin, Target } from 'lucide-react';
import { cn } from '@/utils/styles';

type EndorsementStatus = 'pinned' | 'selected' | 'reciprocal';

const STATUS_CONFIG: Record<EndorsementStatus, { label: string; Icon: typeof Pin }> = {
  pinned: { label: 'Pinned', Icon: Pin },
  selected: { label: 'Selected', Icon: Target },
  reciprocal: { label: 'Reciprocal', Icon: ArrowLeftRight },
};

interface EndorsementStatusCardProps {
  endorsement: EndorsementRecord;
  isPinned?: boolean;
  isSelected?: boolean;
  isReciprocal?: boolean;
  authorNameSuffix?: ReactNode;
}

export const EndorsementStatusCard: FC<EndorsementStatusCardProps> = ({
  endorsement,
  isPinned = false,
  isSelected = false,
  isReciprocal = false,
  authorNameSuffix,
}) => {
  const statuses: EndorsementStatus[] = [];
  if (isSelected) statuses.push('selected');
  if (isPinned) statuses.push('pinned');
  if (isReciprocal) statuses.push('reciprocal');

  const headerRightContent =
    statuses.length > 0 ? (
      <>
        {statuses.map((status) => {
          const { label, Icon } = STATUS_CONFIG[status];
          return (
            <Badge key={status} variant="primary" size="xs" className="gap-1">
              <Icon className="h-3 w-3" />
              {label}
            </Badge>
          );
        })}
      </>
    ) : undefined;

  return (
    <div className={cn('rounded-xl', isSelected && 'border border-blue-200 endorsement-highlight')}>
      <EndorsementFeedItem
        endorsement={endorsement}
        className="mb-0"
        authorNameSuffix={authorNameSuffix}
        headerRightContent={headerRightContent}
      />
    </div>
  );
};
