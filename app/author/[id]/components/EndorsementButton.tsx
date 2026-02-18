'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/icons/Icon';
import { BaseModal } from '@/components/ui/BaseModal';
import { toast } from 'react-hot-toast';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useUser } from '@/contexts/UserContext';
import { useEndorsementQualifiers, useEndorsementStatus } from '@/hooks/useEndorsements';

interface EndorsementButtonProps {
  readonly userId?: number;
  readonly userFullName?: string;
}

export function EndorsementButton({ userId, userFullName }: EndorsementButtonProps) {
  const { user: currentUser } = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    isEndorsed,
    qualifier: statusQualifier,
    anecdote: statusAnecdote,
    isLoading,
    isSyncing,
    endorse,
    updateEndorsement,
    removeEndorsement,
  } = useEndorsementStatus({
    endorserUser: currentUser?.id,
    endorsedUser: userId,
    enabled: !!currentUser && !!userId,
    includeEndorserAuthor: true,
  });
  const { qualifiers: availableQualifiers, isLoading: isLoadingQualifiers } =
    useEndorsementQualifiers();
  const [showQualifierModal, setShowQualifierModal] = useState(false);
  const [selectedQualifier, setSelectedQualifier] = useState<string | undefined>(undefined);
  const [anecdote, setAnecdote] = useState('');
  const isDisabled = isLoading || isSyncing;
  const displayName = userFullName?.trim() ? userFullName : 'this user';

  const goToEndorsementsTab = () => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', 'endorsements');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const resetModalState = () => {
    setSelectedQualifier(undefined);
    setAnecdote('');
  };

  const openModalWithValues = (qualifier?: string, initialAnecdote?: string) => {
    setSelectedQualifier(qualifier);
    setAnecdote(initialAnecdote ?? '');
    setShowQualifierModal(true);
  };

  const handleEndorseClick = async () => {
    goToEndorsementsTab();
    if (!currentUser) {
      toast.error('Please sign in to endorse users.');
      return;
    }

    if (isEndorsed) {
      openModalWithValues(statusQualifier, statusAnecdote);
      return;
    }

    try {
      await endorse(undefined, undefined);
      toast.success('Endorsed');
      openModalWithValues(undefined, '');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to endorse user';
      toast.error(message);
    }
  };

  const handleSaveEndorsement = async () => {
    if (!currentUser) {
      toast.error('Please sign in to update endorsements.');
      return;
    }

    try {
      const trimmedAnecdote = anecdote.trim();
      const anecdotePayload = trimmedAnecdote.length > 0 ? trimmedAnecdote : '';
      await updateEndorsement(selectedQualifier ?? '', anecdotePayload);
      toast.success('Endorsement updated');
      setShowQualifierModal(false);
      resetModalState();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update endorsement';
      toast.error(message);
    }
  };

  const handleRemoveEndorsement = async () => {
    goToEndorsementsTab();
    if (!currentUser) {
      toast.error('Please sign in to remove endorsements.');
      return;
    }

    try {
      await removeEndorsement();
      toast.success('Endorsement removed');
      setShowQualifierModal(false);
      resetModalState();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to remove endorsement';
      toast.error(message);
    }
  };

  const handleQualifierClick = (qualifierCode: string) => {
    setSelectedQualifier((prev) => (prev === qualifierCode ? undefined : qualifierCode));
  };

  return (
    <>
      <Button onClick={handleEndorseClick} variant="outlined" disabled={isDisabled}>
        <Icon name={isEndorsed ? 'verify2' : 'verify1'} className="mr-2 h-4 w-4" />
        {isEndorsed ? 'Endorsed' : 'Endorse'}
      </Button>

      <BaseModal
        isOpen={showQualifierModal}
        onClose={() => {
          setShowQualifierModal(false);
          resetModalState();
        }}
        title="Thanks for the endorsement!"
        maxWidth="max-w-[31rem]"
        className="md:!w-[31rem] md:!max-w-[31rem]"
        footer={
          <div className="flex w-full flex-col gap-2 sm:!flex-row sm:!items-center sm:!justify-end">
            <Button
              variant="outlined"
              onClick={handleRemoveEndorsement}
              disabled={isSyncing}
              className="w-full sm:!w-auto"
            >
              Remove
            </Button>
            <Button
              variant="outlined"
              onClick={handleSaveEndorsement}
              disabled={isSyncing}
              className="w-full sm:!w-auto"
            >
              {isSyncing ? 'Updating...' : 'Update'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="mb-2 text-sm text-gray-600">How do you know {displayName} (optional)?</p>
          <div className="mb-6">
            {isLoadingQualifiers ? (
              <div className="py-4 text-center text-gray-500">Loading qualifiers...</div>
            ) : (
              <div className="space-y-2">
                {availableQualifiers.map((qualifier) => (
                  <label
                    key={qualifier.code}
                    className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 p-3 transition-colors hover:bg-gray-50"
                  >
                    <input
                      type="radio"
                      name="endorsement-qualifier"
                      checked={selectedQualifier === qualifier.code}
                      onClick={() => handleQualifierClick(qualifier.code)}
                      onChange={() => undefined}
                      disabled={isSyncing}
                      className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-sm text-gray-700">{qualifier.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="endorsement-anecdote" className="mb-2 mt-4 block text-sm text-gray-600">
              Add a personal anecdote (optional)
            </label>
            <textarea
              id="endorsement-anecdote"
              value={anecdote}
              onChange={(event) => setAnecdote(event.target.value)}
              placeholder="Share any personal anecdotes on how you know this user..."
              disabled={isSyncing}
              className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-blue-500"
              rows={3}
              maxLength={500}
            />
            <div className="mt-1 text-right text-xs text-gray-500">
              {anecdote.length}/500 characters
            </div>
          </div>
        </div>
      </BaseModal>
    </>
  );
}
