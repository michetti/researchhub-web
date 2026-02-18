import {
  EndorsementQualifier,
  EndorsementRecord,
  EndorsementService,
} from '@/services/endorsement.service';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

const ENDORSEMENTS_QUERY_KEY = 'endorsements';

/**
 * Controls which side of endorsements to fetch for `useEndorsements`.
 * - `received`: endorsements where the user is the endorsed target.
 * - `given`: endorsements created by the user.
 */
type EndorsementDirection = 'received' | 'given';

/**
 * Options accepted by `useEndorsements`.
 */
interface UseEndorsementsOptions {
  /** User id used as filter (target user for `received`, endorser for `given`). */
  userId?: number;
  /** When false, disables the query. Defaults to enabled. */
  enabled?: boolean;
  /** Includes `endorserAuthor` payload when supported by the API. */
  includeEndorserAuthor?: boolean;
  /** Which endorsement direction to load. Defaults to `received`. */
  direction?: EndorsementDirection;
}

/**
 * Query result from `useEndorsementQualifiers`.
 */
export interface UseEndorsementQualifiersResult {
  /** Selectable qualifier options from `/api/endorsements/qualifiers/`. */
  qualifiers: EndorsementQualifier[];
  /** True while qualifier options are being loaded. */
  isLoading: boolean;
  /** Query error, if any. */
  error: Error | null;
}

/**
 * Options accepted by `useEndorsementStatus`.
 */
export interface UseEndorsementStatusOptions {
  /** Current user id (the user who may have authored the endorsement). */
  endorserUser?: number;
  /** Target user id (the user being endorsed). */
  endorsedUser?: number;
  /** When false, disables the status query. Defaults to enabled. */
  enabled?: boolean;
  /** Includes `endorserAuthor` payload when supported by the API. */
  includeEndorserAuthor?: boolean;
}

/**
 * Status and mutation API returned by `useEndorsementStatus`.
 */
export interface UseEndorsementStatusResult {
  /** Whether an endorsement from endorser->endorsed currently exists. */
  isEndorsed: boolean;
  /** Existing endorsement id, or null when not endorsed. */
  endorsementId: number | null;
  /** Optional qualifier code on the existing endorsement. */
  qualifier?: string;
  /** Optional anecdote on the existing endorsement. */
  anecdote?: string;
  /** Raw endorsement record when one exists, else null. */
  endorsement: EndorsementRecord | null;
  /** True while the status query is loading/refetching. */
  isLoading: boolean;
  /** True while any endorsement mutation is running. */
  isSyncing: boolean;
  /** Combined query/mutation error, if any. */
  error: Error | null;
  /**
   * Creates an endorsement from `endorserUser` to `endorsedUser`.
   *
   * @param qualifier Optional qualifier code.
   * @param anecdote Optional anecdote.
   * @returns Resolves when mutation completes.
   * @throws {Error} When ids are missing or the API call fails.
   */
  endorse: (qualifier?: string, anecdote?: string) => Promise<void>;
  /**
   * Updates the existing endorsement qualifier/anecdote.
   *
   * @param qualifier Optional replacement qualifier code.
   * @param anecdote Optional replacement anecdote.
   * @returns Resolves when mutation completes.
   * @throws {Error} When no existing endorsement is found or the API call fails.
   */
  updateEndorsement: (qualifier?: string, anecdote?: string) => Promise<void>;
  /**
   * Removes the existing endorsement.
   *
   * @returns Resolves when mutation completes.
   * @throws {Error} When no existing endorsement is found or the API call fails.
   */
  removeEndorsement: () => Promise<void>;
}

/**
 * Loads endorsements for a user with cursor pagination support.
 *
 * @param options Query options controlling user filter, direction, and query behavior.
 * @returns Paginated endorsements state and pagination controls.
 */
export function useEndorsements({
  userId,
  enabled,
  includeEndorserAuthor = true,
  direction = 'received',
}: UseEndorsementsOptions) {
  const isEnabled = enabled !== false && !!userId;

  const {
    data,
    error,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isPending,
    isError,
  } = useInfiniteQuery({
    queryKey: [ENDORSEMENTS_QUERY_KEY, direction, userId, includeEndorserAuthor],
    queryFn: async ({ pageParam }) => {
      const nextUrl = pageParam as string | null;
      if (nextUrl) {
        return EndorsementService.getEndorsements({ nextUrl });
      }

      const filters = direction === 'given' ? { endorserUser: userId } : { endorsedUser: userId };

      return EndorsementService.getEndorsements({
        ...filters,
        includeEndorserAuthor,
      });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next,
    enabled: isEnabled,
  });

  const endorsements = data ? data.pages.flatMap((page) => page.results) : [];
  const totalCount = data?.pages[0]?.count ?? 0;

  return {
    endorsements,
    totalCount,
    isPending,
    error: error as Error | null,
    isError,
    hasNextPage,
    fetchNextPage,
    isFetching,
    isFetchingNextPage,
  };
}

/**
 * Convenience wrapper around `useEndorsements` for endorsements authored by the given user.
 *
 * @param options Same options as `useEndorsements`, excluding `direction`.
 * @returns The same result object as `useEndorsements`, preconfigured with `direction: 'given'`.
 */
export function useGivenEndorsements(options: Omit<UseEndorsementsOptions, 'direction'>) {
  return useEndorsements({
    ...options,
    direction: 'given',
  });
}

/**
 * Fetches up to `topCount` endorsements received by a specific user.
 *
 * @param endorsedUserId Target user id who received endorsements.
 * @param topCount Maximum number of endorsements to return.
 * @param includeEndorserAuthor Includes `endorserAuthor` payload when supported by the API.
 * @returns A list with at most `topCount` endorsements.
 * @throws {Error} Propagates API/service errors from `EndorsementService.getEndorsements`.
 */
export async function fetchTopEndorsements(
  endorsedUserId: number,
  topCount: number,
  includeEndorserAuthor = true
): Promise<EndorsementRecord[]> {
  if (!endorsedUserId || topCount <= 0) {
    return [];
  }

  const endorsements: EndorsementRecord[] = [];
  let nextUrl: string | null = null;

  while (endorsements.length < topCount) {
    const page = await EndorsementService.getEndorsements(
      nextUrl
        ? { nextUrl }
        : {
            endorsedUser: endorsedUserId,
            includeEndorserAuthor,
          }
    );

    endorsements.push(...page.results);

    if (!page.next) {
      break;
    }

    nextUrl = page.next;
  }

  return endorsements.slice(0, topCount);
}

/**
 * Fetches available endorsement qualifier options.
 *
 * @returns Qualifier options and query state.
 */
export function useEndorsementQualifiers(): UseEndorsementQualifiersResult {
  const { data, isPending, error } = useQuery({
    queryKey: ['endorsementQualifiers'],
    queryFn: () => EndorsementService.getQualifiers(),
    staleTime: 1000 * 60 * 60,
  });

  return {
    qualifiers: data ?? [],
    isLoading: isPending,
    error: error as Error | null,
  };
}

/**
 * Resolves endorsement status between a potential endorser and endorsed user,
 * and exposes create/update/delete mutations for that relationship.
 *
 * @param options Endorser/endorsed ids and query options.
 * @returns Endorsement status, current record, and mutation methods.
 */
export function useEndorsementStatus(
  options: UseEndorsementStatusOptions
): UseEndorsementStatusResult {
  const endorserUser = options.endorserUser;
  const endorsedUser = options.endorsedUser;
  const includeEndorserAuthor = options.includeEndorserAuthor ?? false;
  const isEnabled = options.enabled !== false && !!endorserUser && !!endorsedUser;
  const queryClient = useQueryClient();
  const queryKey = ['endorsementStatus', endorserUser, endorsedUser, includeEndorserAuthor];
  const baseStatusQueryKey = ['endorsementStatus', endorserUser, endorsedUser];

  const statusQuery = useQuery({
    queryKey,
    queryFn: async () => {
      if (!endorserUser || !endorsedUser) {
        throw new Error('Endorser and endorsed user ids are required');
      }

      const response = await EndorsementService.getEndorsements({
        endorserUser,
        endorsedUser,
        includeEndorserAuthor,
      });

      const [endorsement] = response.results;
      return endorsement ?? null;
    },
    enabled: isEnabled,
  });

  const endorseMutation = useMutation({
    mutationFn: async ({ qualifier, anecdote }: { qualifier?: string; anecdote?: string }) => {
      if (!endorsedUser) {
        throw new Error('Endorsed user id is required');
      }

      return EndorsementService.endorse(endorsedUser, qualifier, anecdote, includeEndorserAuthor);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey: baseStatusQueryKey });
      await queryClient.invalidateQueries({ queryKey: [ENDORSEMENTS_QUERY_KEY] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ qualifier, anecdote }: { qualifier?: string; anecdote?: string }) => {
      const endorsementId = statusQuery.data?.id;

      if (!endorsementId) {
        throw new Error('No endorsement found to update');
      }

      return EndorsementService.patchEndorsement(
        endorsementId,
        qualifier,
        anecdote,
        includeEndorserAuthor
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey: baseStatusQueryKey });
      await queryClient.invalidateQueries({ queryKey: [ENDORSEMENTS_QUERY_KEY] });
    },
  });

  const removeMutation = useMutation({
    mutationFn: async () => {
      const endorsementId = statusQuery.data?.id;

      if (!endorsementId) {
        throw new Error('No endorsement found to remove');
      }

      return EndorsementService.deleteEndorsement(endorsementId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey: baseStatusQueryKey });
      await queryClient.invalidateQueries({ queryKey: [ENDORSEMENTS_QUERY_KEY] });
    },
  });

  const isSyncing =
    endorseMutation.isPending || updateMutation.isPending || removeMutation.isPending;

  const endorse = async (qualifier?: string, anecdote?: string) => {
    if (!isEnabled || isSyncing) {
      return;
    }

    await endorseMutation.mutateAsync({ qualifier, anecdote });
  };

  const updateEndorsement = async (qualifier?: string, anecdote?: string) => {
    if (!isEnabled || isSyncing) {
      return;
    }

    await updateMutation.mutateAsync({ qualifier, anecdote });
  };

  const removeEndorsement = async () => {
    if (!isEnabled || isSyncing) {
      return;
    }

    await removeMutation.mutateAsync();
  };

  return {
    isEndorsed: !!statusQuery.data,
    endorsementId: statusQuery.data?.id ?? null,
    qualifier: statusQuery.data?.qualifier,
    anecdote: statusQuery.data?.anecdote,
    endorsement: statusQuery.data ?? null,
    isLoading: statusQuery.isPending || statusQuery.isFetching,
    isSyncing,
    error:
      (statusQuery.error as Error | null) ||
      (endorseMutation.error as Error | null) ||
      (updateMutation.error as Error | null) ||
      (removeMutation.error as Error | null),
    endorse,
    updateEndorsement,
    removeEndorsement,
  };
}
