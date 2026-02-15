import { Notification } from '@/types/notification';
import Link from 'next/link';
import { formatTimestamp } from '@/utils/date';
import {
  getNotificationInfo,
  formatNotificationMessage,
  getHubDetailsFromNotification,
  formatNavigationUrl,
  getRSCAmountFromNotification,
} from './lib/formatNotification';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Icon } from '@/components/ui/icons/Icon';
import clsx from 'clsx';
import { TopicAndJournalBadge } from '@/components/ui/TopicAndJournalBadge';
import { ChevronRight } from 'lucide-react';
import { CurrencyBadge } from '@/components/ui/CurrencyBadge';
import { useExchangeRate } from '@/contexts/ExchangeRateContext';
import { useRouter } from 'next/navigation';
import { useEndorsementQualifiers } from '@/hooks/useEndorsements';
import { ENDORSEMENT_QUALIFIER_LABELS } from '@/utils/endorsementQualifiers';

interface NotificationItemProps {
  notification: Notification;
}

interface EndorsementDetailsProps {
  qualifier?: string;
  anecdote?: string;
}

function EndorsementDetails({ qualifier, anecdote }: EndorsementDetailsProps) {
  const { qualifiers: availableQualifiers } = useEndorsementQualifiers();
  const trimmedAnecdote = anecdote?.trim();
  const hasQualifier = !!qualifier;

  if (!trimmedAnecdote && !hasQualifier) {
    return null;
  }

  const qualifierLabelMap =
    availableQualifiers.length > 0
      ? availableQualifiers.reduce(
          (acc, qualifier) => {
            acc[qualifier.code] = qualifier.label;
            return acc;
          },
          {} as Record<string, string>
        )
      : ENDORSEMENT_QUALIFIER_LABELS;

  return (
    <div className="mt-2 space-y-2">
      {trimmedAnecdote && (
        <div className="text-xs text-gray-700 bg-gray-50 border border-gray-200 rounded-md px-2 py-1.5 line-clamp-2 break-words">
          {trimmedAnecdote}
        </div>
      )}
      {hasQualifier && qualifier && (
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="default" size="xs">
            {qualifierLabelMap[qualifier] || qualifier}
          </Badge>
        </div>
      )}
    </div>
  );
}

export function NotificationItem({ notification }: NotificationItemProps) {
  const router = useRouter();
  const notificationInfo = getNotificationInfo(notification);
  const { exchangeRate } = useExchangeRate();
  const message = formatNotificationMessage(notification, exchangeRate);
  const formattedNavigationUrl = formatNavigationUrl(notification);
  const hasNavigationUrl = !!formattedNavigationUrl && formattedNavigationUrl.trim() !== '';
  const rscAmount = getRSCAmountFromNotification(notification);
  const isEndorsementReceived = notification.type === 'ENDORSEMENT_RECEIVED';
  const endorserName = notification.actionUser?.fullName || 'Someone';
  const endorserAuthorId = notification.actionUser?.authorProfile?.id;

  const hubDetails = getHubDetailsFromNotification(notification);

  // Add helper to determine if notification is a received type
  const isReceivedRSC = [
    'FUNDRAISE_PAYOUT',
    'RSC_SUPPORT_ON_DIS',
    'RSC_SUPPORT_ON_DOC',
    'RSC_WITHDRAWAL_COMPLETE',
    'BOUNTY_PAYOUT',
  ].includes(notification.type);

  const IndicatorSection = (
    <div className="w-2 flex-shrink-0 flex items-center justify-center self-center">
      <div
        className={clsx(
          'w-2 h-2 rounded-full',
          !notification.read ? 'bg-primary-500' : 'bg-transparent'
        )}
      ></div>
    </div>
  );

  const AvatarSection =
    notification.actionUser && notificationInfo.useAvatar ? (
      <div className="flex-shrink-0 w-[40px] h-[40px]" onClick={(e) => e.stopPropagation()}>
        <Avatar
          src={notification.actionUser?.authorProfile?.profileImage}
          alt={notification.actionUser?.fullName || 'User'}
          size="md"
          authorId={notification.actionUser?.authorProfile?.id}
        />
      </div>
    ) : (
      <div
        className={clsx(
          'w-[40px] h-[40px] flex items-center justify-center rounded-full bg-white flex-shrink-0'
        )}
      >
        <Icon name={notificationInfo.icon} size={18} />
      </div>
    );

  const ContentSection = (
    <div className="flex-grow min-w-0">
      <div className="flex items-center gap-2 mb-1">
        {hubDetails && (
          <div className="inline-block">
            <TopicAndJournalBadge name={hubDetails.name} slug={hubDetails.slug} size="sm" />
          </div>
        )}
        {rscAmount && (
          <div className="inline-block">
            <CurrencyBadge
              amount={rscAmount}
              size="xs"
              variant={isReceivedRSC ? 'received' : 'badge'}
              showText
              className="py-0.5"
            />
          </div>
        )}
      </div>
      {isEndorsementReceived ? (
        <div className="text-sm text-gray-900">
          {endorserAuthorId ? (
            <Link
              href={`/author/${endorserAuthorId}`}
              className="font-semibold hover:text-blue-600"
              onClick={(event) => event.stopPropagation()}
            >
              {endorserName}
            </Link>
          ) : (
            <span className="font-semibold">{endorserName}</span>
          )}
          <span className="text-gray-600"> endorsed you</span>
        </div>
      ) : (
        <div className="text-sm font-medium text-gray-900">{message}</div>
      )}
      {isEndorsementReceived && (
        <EndorsementDetails
          qualifier={notification.extra?.qualifier}
          anecdote={notification.extra?.anecdote}
        />
      )}
      <div className="text-xs text-gray-500 mt-1">
        {formatTimestamp(notification.createdDate.toISOString())}
      </div>
    </div>
  );

  const NavigationIndicator = hasNavigationUrl && (
    <div className="text-gray-400 group-hover:text-gray-600 transition-colors flex-shrink-0">
      <ChevronRight size={16} />
    </div>
  );

  return (
    <div className="group">
      <div
        className={clsx(
          'relative py-3 px-2 border-b border-gray-200',
          notification.read
            ? hasNavigationUrl
              ? 'hover:bg-gray-50'
              : ''
            : hasNavigationUrl
              ? 'bg-primary-50/40 hover:bg-primary-50/60'
              : 'bg-primary-50/40',
          hasNavigationUrl ? 'cursor-pointer' : ''
        )}
        onClick={() => {
          if (hasNavigationUrl && formattedNavigationUrl) {
            router.push(formattedNavigationUrl);
          }
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center">
            {IndicatorSection}
            <div className="ml-2 flex gap-3 items-center">
              {AvatarSection}
              {ContentSection}
            </div>
          </div>
          {hasNavigationUrl && NavigationIndicator}
        </div>
      </div>
    </div>
  );
}
