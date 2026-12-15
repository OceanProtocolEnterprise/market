import { AssetFilter, LoggerInstance } from '@oceanprotocol/lib'
import { generateBaseQuery, parseFilters, queryMetadata } from '@utils/aquarius'
import queryString from 'query-string'
import { CancelToken } from 'axios'
import {
  SortDirectionOptions,
  SortTermOptions
} from '../../@types/aquarius/SearchQuery'
import { filterSets, getInitialFilters } from './Filter'
import { State } from 'src/@types/ddo/State'

export function updateQueryStringParameter(
  uri: string,
  key: string,
  newValue: string
): string {
  const regex = new RegExp('([?&])' + key + '=.*?(&|$)', 'i')
  const separator = uri.indexOf('?') !== -1 ? '&' : '?'

  if (uri.match(regex)) {
    return uri.replace(regex, '$1' + key + '=' + newValue + '$2')
  } else {
    return uri + separator + key + '=' + newValue
  }
}

export function buildSearchPageUrl(
  pathname: string,
  search: string,
  page: number
): string {
  const parsed = queryString.parse(search, {
    arrayFormat: 'separator',
    arrayFormatSeparator: ','
  })

  parsed.page = String(page)

  const query = queryString.stringify(parsed, {
    arrayFormat: 'separator',
    arrayFormatSeparator: ','
  })

  return query ? `${pathname}?${query}` : pathname
}

function normalizeSearchPage(page?: string): number {
  const parsedPage = Number(page)

  return Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1
}

function getSearchQuery(
  chainIds: number[],
  text?: string,
  owner?: string,
  tags?: string | string[],
  page?: string,
  offset?: string,
  sort?: string,
  sortDirection?: string,
  serviceType?: string | string[],
  accessType?: string | string[],
  priceType?: string | string[],
  supportedBlockchain?: string | string[],
  filterSet?: string | string[],
  assetState?: string | string[],
  nodeUriIndex?: string | string[]
): AssetQuery {
  const filter: AssetFilter = {}

  const stateNumbers = (Array.isArray(assetState) ? assetState : [assetState])
    .filter((state) => state !== undefined && state !== '')
    .map(Number)
    .filter((state) => !isNaN(state))
  filter.nftStates =
    stateNumbers.length > 0
      ? stateNumbers
      : [State.Active, State.EndOfLife, State.OrderingIsTemporaryDisabled]

  if (tags) {
    filter.tags = Array.isArray(tags) ? tags : [tags]
  } else {
    // the node matches each word in the name, description, author, tags, owner and
    // datatoken fields, or the whole text as a DID
    const searchTerm = text?.trim().slice(0, 512)
    if (searchTerm) filter.text = searchTerm
  }

  const selectedBlockchainIds = (
    Array.isArray(supportedBlockchain)
      ? supportedBlockchain
      : supportedBlockchain
      ? [supportedBlockchain]
      : []
  )
    .map((chainId) => Number(chainId))
    .filter((chainId) => Number.isFinite(chainId))

  const effectiveChainIds =
    selectedBlockchainIds.length > 0
      ? chainIds.filter((chainId) => selectedBlockchainIds.includes(chainId))
      : chainIds

  const filtersList = getInitialFilters(
    { accessType, serviceType, priceType, filterSet, nodeUriIndex },
    ['accessType', 'serviceType', 'priceType', 'filterSet', 'nodeUriIndex']
  )
  Object.assign(filter, parseFilters(filtersList, filterSets))

  const baseQueryParams = {
    chainIds: effectiveChainIds,
    filter,
    page: normalizeSearchPage(page),
    size: Number(offset) || 21,
    sortOptions: { sortBy: sort, sortDirection }
  } as BaseQueryParams

  return generateBaseQuery(baseQueryParams)
}

export async function getResults(
  params: {
    text?: string
    owner?: string
    tags?: string | string[]
    categories?: string
    page?: string
    offset?: string
    sort?: string
    sortOrder?: string
    serviceType?: string | string[]
    accessType?: string | string[]
    priceType?: string | string[]
    supportedBlockchain?: string | string[]
    filterSet?: string[]
    assetState?: string | string[]
    nodeUriIndex?: string | string[]
  },
  chainIds: number[],
  cancelToken?: CancelToken
): Promise<PagedAssets> {
  const {
    text,
    owner,
    tags,
    page,
    offset,
    sort,
    sortOrder,
    serviceType,
    accessType,
    priceType,
    supportedBlockchain,
    filterSet,
    assetState,
    nodeUriIndex
  } = params

  const normalizedPage = normalizeSearchPage(page)
  const searchQuery = getSearchQuery(
    chainIds,
    text,
    owner,
    tags,
    page,
    offset,
    sort,
    sortOrder,
    serviceType,
    accessType,
    priceType,
    supportedBlockchain,
    filterSet,
    assetState,
    nodeUriIndex
  )
  const queryResult = await queryMetadata(searchQuery, cancelToken)

  const normalizedQueryResult = queryResult
    ? {
        ...queryResult,
        page: normalizedPage
      }
    : queryResult

  return normalizedQueryResult?.results?.length === 0
    ? {
        ...normalizedQueryResult,
        totalPages: 0,
        totalResults: 0
      }
    : normalizedQueryResult
}

export async function addExistingParamsToUrl(
  location: Location,
  excludedParams: string[]
): Promise<string> {
  const parsed = queryString.parse(location.search)
  let urlLocation = '/search?'
  if (Object.keys(parsed).length > 0) {
    for (const queryParam in parsed) {
      if (!excludedParams.includes(queryParam)) {
        if (queryParam === 'page' && excludedParams.includes('text')) {
          LoggerInstance.log('remove page when starting a new search')
        } else {
          const value = parsed[queryParam]
          urlLocation = `${urlLocation}${queryParam}=${value}&`
        }
      }
    }
  } else {
    // sort should be relevance when fixed in aqua
    urlLocation = `${urlLocation}sort=${encodeURIComponent(
      SortTermOptions.Created
    )}&sortOrder=${SortDirectionOptions.Descending}&`
  }
  urlLocation = urlLocation.slice(0, -1)
  return urlLocation
}
