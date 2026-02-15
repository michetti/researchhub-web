import { ApiClient } from '@/services/client';
import camelcaseKeys from 'camelcase-keys';
import snakecaseKeys from 'snakecase-keys';

/**
 * Endorsement qualifier option returned by the qualifiers endpoint.
 */
export interface EndorsementQualifier {
  code: string;
  label: string;
}

/**
 * Minimal author data returned when `include_endorser_author=true`.
 */
export interface EndorsementAuthor {
  id: number;
  firstName: string;
  lastName: string;
  profileImage?: string | null;
}

/**
 * Endorsement payload returned by the endorsements API.
 */
export interface EndorsementRecord {
  id: number;
  endorserUserId: number;
  endorsedUserId: number;
  isReciprocal: boolean;
  qualifier?: string;
  anecdote?: string;
  authorityScore: number;
  createdDate: string;
  updatedDate: string;
  endorserAuthor?: EndorsementAuthor;
}

/**
 * Paginated endorsements response shape.
 */
export interface EndorsementsResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: EndorsementRecord[];
}

/**
 * Parameters used to query endorsements.
 */
export interface GetEndorsementsParams {
  endorserUserId?: number;
  endorsedUserId?: number;
  includeEndorserAuthor?: boolean;
  /**
   * Absolute pagination URL from a previous `EndorsementsResponse.next` value.
   * When provided, the other arguments are ignored.
   */
  nextUrl?: string | null;
}

export class EndorsementService {
  private static readonly BASE_PATH = '/api/endorsements';

  /**
   * Builds a query string from camelCase input by converting keys to snake_case
   * and omitting empty values.
   *
   * @param params Key-value params to append to the URL.
   * @returns Query string prefixed with `?`, or an empty string when no params are set.
   */
  private static getSearchParams(params: Record<string, any>): string {
    const searchParams = new URLSearchParams();
    const snakeCaseParams = snakecaseKeys(params, { deep: false }) as Record<string, unknown>;

    for (const [key, value] of Object.entries(snakeCaseParams)) {
      if (value !== undefined && value !== null) {
        searchParams.append(key, value.toString());
      }
    }

    return searchParams.toString() ? `?${searchParams.toString()}` : '';
  }

  /**
   * Converts snake_case API payload keys into camelCase for app usage.
   *
   * @param payload Raw API payload.
   * @returns CamelCase payload.
   */
  private static toCamelCase<T>(payload: unknown): T {
    return camelcaseKeys(payload as Record<string, unknown> | Array<Record<string, unknown>>, {
      deep: true,
    }) as T;
  }

  /**
   * Fetches the list of selectable endorsement qualifiers.
   *
   * @returns List of available endorsement qualifiers.
   * @throws {ApiError | Error} When the request fails.
   */
  static async getQualifiers(): Promise<EndorsementQualifier[]> {
    const result = await ApiClient.get(`${this.BASE_PATH}/qualifiers/`);
    return this.toCamelCase<EndorsementQualifier[]>(result);
  }

  /**
   * Creates a new endorsement for the target user.
   *
   * @param endorsedUserId Target user id being endorsed.
   * @param qualifier Optional qualifier code.
   * @param anecdote Optional supporting anecdote text.
   * @param includeEndorserAuthor When true, includes expanded endorser author payload.
   * @returns Newly created endorsement in camelCase.
   * @throws {ApiError | Error} When the request fails.
   */
  static async endorse(
    endorsedUserId: number,
    qualifier?: string,
    anecdote?: string,
    includeEndorserAuthor?: boolean
  ): Promise<EndorsementRecord> {
    const searchParams = this.getSearchParams({ includeEndorserAuthor });
    const path = `${this.BASE_PATH}/${searchParams}`;
    const response = await ApiClient.post(path, {
      endorsed_user_id: endorsedUserId,
      qualifier,
      anecdote,
    });
    return this.toCamelCase<EndorsementRecord>(response);
  }

  /**
   * Updates qualifier and/or anecdote for an existing endorsement.
   *
   * @param endorsementId Endorsement id to update.
   * @param qualifier Optional replacement qualifier code.
   * @param anecdote Optional replacement anecdote.
   * @param includeEndorserAuthor When true, includes expanded endorser author payload.
   * @returns Updated endorsement in camelCase.
   * @throws {ApiError | Error} When the request fails.
   */
  static async patchEndorsement(
    endorsementId: number,
    qualifier?: string,
    anecdote?: string,
    includeEndorserAuthor?: boolean
  ): Promise<EndorsementRecord> {
    const searchParams = this.getSearchParams({ includeEndorserAuthor });
    const path = `${this.BASE_PATH}/${endorsementId}/${searchParams}`;
    const response = await ApiClient.patch(path, {
      qualifier,
      anecdote,
    });
    return this.toCamelCase<EndorsementRecord>(response);
  }

  /**
   * Deletes an endorsement by id.
   *
   * @param endorsementId Endorsement id to delete.
   * @returns Resolves when delete succeeds.
   * @throws {ApiError | Error} When the request fails.
   */
  static async deleteEndorsement(endorsementId: number): Promise<void> {
    return ApiClient.delete<void>(`${this.BASE_PATH}/${endorsementId}/`);
  }

  /**
   * Retrieves endorsements with optional user filters.
   * Supports cursor pagination via a full `nextUrl`.
   *
   * @param params Endorsement list query options.
   * @returns Paginated endorsements in camelCase.
   * @throws {ApiError | Error} When the request fails.
   */
  static async getEndorsements(params: GetEndorsementsParams): Promise<EndorsementsResponse> {
    if (params.nextUrl) {
      const nextPageResponse = await ApiClient.get(params.nextUrl);
      return this.toCamelCase<EndorsementsResponse>(nextPageResponse);
    }

    const searchParams = this.getSearchParams(params);
    const path = `${this.BASE_PATH}/${searchParams}`;
    const response = await ApiClient.get(path);
    return this.toCamelCase<EndorsementsResponse>(response);
  }
}
