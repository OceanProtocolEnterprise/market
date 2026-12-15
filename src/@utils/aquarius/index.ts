import {
  AssetFilter,
  LoggerInstance,
  ProviderInstance,
  QueryResult,
  SearchQuery as NodeSearchQuery
} from '@oceanprotocol/lib'
import { AssetSelectionAsset } from '@shared/FormInput/InputElement/AssetSelection'
import axios, { CancelToken } from 'axios'
import {
  metadataCacheUri,
  allowDynamicPricing,
  nodeUriIndex,
  dataspace
} from '../../../app.config.cjs'
import {
  SortDirectionOptions,
  SortTermOptions
} from '../../@types/aquarius/SearchQuery'
import {
  transformAssetToAssetSelection,
  transformAssetToAssetSelectionDataset
} from '../assetConverter'
import addressConfig from '../../../address.config.cjs'
import { isValidDid } from '@utils/ddo'
import { Filters } from '@context/Filter'
import { filterSets } from '@components/Search/Filter'
import { Asset } from 'src/@types/Asset'
import { State } from 'src/@types/ddo/State'
import { resolveServiceTokenSymbol } from '@utils/priceToken'
import {
  CONTAINER_UPDATE_REQUIRED_MESSAGE,
  getExplicitTrustedAlgorithm,
  hasTrustedContainerChanged
} from '@utils/computeContainerUpdates'

// The node reads the first 10000 documents of a query at most (page x size)
export const MAX_RESULT_WINDOW = 10000
export const MAXIMUM_NUMBER_OF_PAGES_WITH_RESULTS = 476
// the market shows DDO v5 assets only
const DDO_VERSION = '5.0.0'
const DEFAULT_PAGE_SIZE = 1000

type SortBy = AssetQuery['sort']['by']

// the sort key of the node for a sort option of the market (the URL keeps the old values)
const SORT_BY: Record<string, SortBy> = {
  [SortTermOptions.Created]: 'created',
  [SortTermOptions.Relevance]: 'relevance',
  [SortTermOptions.Orders]: 'orders',
  [SortTermOptions.Price]: 'price',
  [SortTermOptions.TokenSymbol]: 'tokenSymbol',
  created: 'created',
  relevance: 'relevance',
  orders: 'orders',
  price: 'price',
  tokenSymbol: 'tokenSymbol'
}

export function toNodeSort(
  sortOptions?: SortOptions
): AssetQuery['sort'] | undefined {
  const by = sortOptions?.sortBy && SORT_BY[sortOptions.sortBy]
  if (!by) return undefined
  return {
    by,
    order:
      sortOptions.sortDirection === SortDirectionOptions.Ascending
        ? 'asc'
        : 'desc'
  }
}

function toPage(page?: number): number {
  const parsed = Number(page)
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1
}

function toSize(size?: number): number {
  const parsed = Number(size)
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_PAGE_SIZE
  return Math.min(Math.floor(parsed), MAX_RESULT_WINDOW)
}

function nonEmpty<T>(values?: T[]): T[] | undefined {
  return values?.length > 0 ? values : undefined
}

function getTotalPages(totalResults: number, size: number): number {
  return Math.min(
    Math.ceil(totalResults / size),
    Math.floor(MAX_RESULT_WINDOW / size)
  )
}

/**
 * The asset filters of the market filter panel (search page, profile).
 * @returns the node filters for the selected values; unset filters are left out
 */
export function parseFilters(
  filtersList: Filters,
  filterSets: { [key: string]: string[] }
): AssetFilter {
  const filter: AssetFilter = {}
  if (!filtersList) return filter

  const values = (key: string): string[] =>
    (filtersList[key] || []).filter((value) => value !== '')

  const serviceTypes = values('accessType') as AssetFilter['serviceTypes']
  if (serviceTypes.length > 0) filter.serviceTypes = serviceTypes

  const types = values('serviceType') as AssetFilter['types']
  if (types.length > 0) filter.types = types

  const priceTypes = values('priceType')
  if (priceTypes.length > 0) filter.priceTypes = priceTypes

  const tags = [
    ...new Set(values('filterSet').flatMap((set) => filterSets[set] || []))
  ]
  if (tags.length > 0) filter.tags = tags

  const filterTime = values('filterTime')
  if (filterTime.length > 0) {
    const createdAfter = new Date(Date.now() - Number(filterTime[0]))
    if (!Number.isNaN(createdAfter.getTime())) {
      filter.createdAfter = createdAfter.toISOString()
    }
  }

  const nftStates = values('assetState')
    .map(Number)
    .filter((state) => Number.isFinite(state))
  if (nftStates.length > 0) filter.nftStates = nftStates

  const serviceEndpoints = values('nodeUriIndex')
  if (serviceEndpoints.length > 0) filter.serviceEndpoints = serviceEndpoints

  return filter
}

function getSupportedBlockchainChainIds(filtersList?: Filters): number[] {
  const selectedBlockchainIds = filtersList?.supportedBlockchain || []

  return selectedBlockchainIds
    .map((chainId) => Number(chainId))
    .filter((chainId) => Number.isFinite(chainId))
}

// the owners and datatokens of address.config.cjs: an asset must match one of them
export function getWhitelistFilter(): AssetFilter['anyOf'][number] | undefined {
  const { whitelists } = addressConfig
  const owners = nonEmpty<string>(whitelists['indexedMetadata.nft.owner'])
  const datatokenAddresses = nonEmpty<string>(
    whitelists['indexedMetadata.stats.datatokenAddress']
  )
  if (!owners && !datatokenAddresses) return undefined
  return {
    ...(owners ? { owners } : {}),
    ...(datatokenAddresses ? { datatokenAddresses } : {})
  }
}

/**
 * The DDO search of the market: the filters of the caller plus the market defaults
 * (DDO v5, chains, purgatory, unlisted assets, dynamic pricing, the indexed nodes,
 * the dataspace and the whitelist).
 * @param allNode do not limit the search to the services of `nodeUriIndex`
 */
export function generateBaseQuery(
  baseQueryParams: BaseQueryParams,
  allNode?: boolean
): AssetQuery {
  const callerFilter = baseQueryParams.filter || {}
  const whitelist = getWhitelistFilter()
  const anyOf = [
    ...(callerFilter.anyOf || []),
    ...(whitelist ? [whitelist] : [])
  ]
  const serviceEndpoints =
    callerFilter.serviceEndpoints ??
    (allNode ? undefined : nonEmpty<string>(nodeUriIndex))

  const chainIds = baseQueryParams.chainIds
    ?.map(Number)
    .filter((chainId) => Number.isInteger(chainId))

  const filter: AssetFilter = {
    versions: [DDO_VERSION],
    ...callerFilter,
    ...(chainIds ? { chainIds } : {}),
    ...(baseQueryParams.ignorePurgatory ? { includePurgatory: true } : {}),
    ...(baseQueryParams.ignoreState ? { includeUnlisted: true } : {}),
    ...(allowDynamicPricing === 'true'
      ? {}
      : {
          excludePriceTypes: [
            ...new Set([...(callerFilter.excludePriceTypes || []), 'pool'])
          ]
        }),
    ...(serviceEndpoints ? { serviceEndpoints } : {}),
    ...(dataspace ? { dataspace } : {}),
    ...(anyOf.length > 0 ? { anyOf } : {})
  }

  const query: AssetQuery = {
    type: 'assets',
    filter,
    page: toPage(baseQueryParams.page),
    size: toSize(baseQueryParams.size)
  }
  const sort = toNodeSort(baseQueryParams.sortOptions)
  if (sort) query.sort = sort
  return query
}

function transformQueryResult(
  queryResult: QueryResult,
  from = 0,
  size = 21
): PagedAssets {
  const parsedFrom = Number(from)
  const parsedSize = Number(size)
  const normalizedFrom =
    Number.isFinite(parsedFrom) && parsedFrom > 0 ? parsedFrom : 0
  const normalizedSize =
    Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : 21

  const totalResults =
    queryResult.totalResults || queryResult.results?.length || 0

  return {
    results: queryResult.results,
    page: normalizedFrom + 1,
    totalPages: getTotalPages(totalResults, normalizedSize),
    totalResults,
    aggregations: {}
  }
}

function getMetadataCacheUris(): string[] {
  return (
    Array.isArray(metadataCacheUri) ? metadataCacheUri : [metadataCacheUri]
  )
    .filter((uri) => typeof uri === 'string')
    .map((uri: string) => uri.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

// The axios cancel token of a caller as the abort signal of an ocean.js request
export function toAbortSignal(cancelToken?: CancelToken): AbortSignal {
  if (!cancelToken) return undefined
  const controller = new AbortController()
  if (cancelToken.reason) {
    controller.abort(cancelToken.reason)
  } else {
    cancelToken.promise
      ?.then((reason) => controller.abort(reason))
      .catch(() => undefined)
  }
  return controller.signal
}

function isCancelled(error: unknown): boolean {
  return axios.isCancel(error) || (error as Error)?.name === 'AbortError'
}

function logQueryError(error: unknown, context: string): void {
  if (isCancelled(error)) {
    LoggerInstance.log(`${context}: cancelled`)
  } else {
    LoggerInstance.error(`${context}: ${(error as Error)?.message}`)
  }
}

interface MetadataCacheQuery<Q> {
  cacheUri: string
  query: Q
}

function getServiceEndpointFilterValues(query: AssetQuery): string[] {
  return [...new Set(query?.filter?.serviceEndpoints || [])]
}

function replaceServiceEndpointFilter(
  query: AssetQuery,
  serviceEndpoint: string
): AssetQuery {
  return {
    ...query,
    filter: { ...query.filter, serviceEndpoints: [serviceEndpoint] }
  }
}

// To merge the answers of several nodes, each node gives every result up to the
// requested page, and the market sorts and pages them together
function prepareMergedCacheQuery(query: AssetQuery): AssetQuery {
  return {
    ...query,
    page: 1,
    size: Math.min(toPage(query.page) * toSize(query.size), MAX_RESULT_WINDOW)
  }
}

function buildMetadataCacheQueries(
  cacheUris: string[],
  query: AssetQuery
): MetadataCacheQuery<AssetQuery>[] {
  const serviceEndpoints = getServiceEndpointFilterValues(query).map(
    (serviceEndpoint) => serviceEndpoint.replace(/\/+$/, '')
  )

  if (serviceEndpoints.length === 0) {
    return cacheUris.map((cacheUri) => ({ cacheUri, query }))
  }

  const matchingCacheUris = cacheUris.filter((cacheUri) =>
    serviceEndpoints.includes(cacheUri)
  )

  if (matchingCacheUris.length === 1) {
    const [cacheUri] = matchingCacheUris

    return [
      {
        cacheUri,
        query: replaceServiceEndpointFilter(query, cacheUri)
      }
    ]
  }

  const cacheQueries = matchingCacheUris.map((cacheUri) => ({
    cacheUri,
    query: replaceServiceEndpointFilter(
      prepareMergedCacheQuery(query),
      cacheUri
    )
  }))

  return cacheQueries.length > 0
    ? cacheQueries
    : cacheUris.map((cacheUri) => ({
        cacheUri,
        query: prepareMergedCacheQuery(query)
      }))
}

function getSortValue(asset: Asset, path: string): string | number | undefined {
  const value = path
    .replace(/\.keyword$/, '')
    .split('.')
    .reduce<unknown>((result, key) => {
      if (!result || typeof result !== 'object') return undefined
      return (result as Record<string, unknown>)[key]
    }, asset)
  const sortableValue = Array.isArray(value) ? value[0] : value

  return typeof sortableValue === 'string' || typeof sortableValue === 'number'
    ? sortableValue
    : undefined
}

type FieldSortBy = Exclude<SortBy, 'relevance'>

const SORT_PATHS: Record<FieldSortBy, string> = {
  created: SortTermOptions.Created,
  orders: SortTermOptions.Orders,
  price: SortTermOptions.Price,
  tokenSymbol: SortTermOptions.TokenSymbol
}

function getMergedSortValue(
  asset: Asset,
  by: FieldSortBy
): string | number | undefined {
  if (by === 'created') {
    return (
      asset?.indexedMetadata?.event?.datetime ??
      asset?.indexedMetadata?.nft?.created
    )
  }

  return getSortValue(asset, SORT_PATHS[by])
}

export function sortMergedResults(
  results: Asset[],
  sort?: AssetQuery['sort']
): Asset[] {
  if (!sort?.by || sort.by === 'relevance') return results
  const { by } = sort

  return [...results].sort((a, b) => {
    const aValue = getMergedSortValue(a, by)
    const bValue = getMergedSortValue(b, by)

    if (aValue === bValue) return 0
    if (typeof aValue === 'undefined') return 1
    if (typeof bValue === 'undefined') return -1

    const comparison =
      typeof aValue === 'number' && typeof bValue === 'number'
        ? aValue - bValue
        : String(aValue).localeCompare(String(bValue))

    return sort.order === 'asc' ? comparison : -comparison
  })
}

// node rankings are not comparable across nodes: alternate each node's ranked rows
function interleaveResults(queryResults: QueryResult[]): Asset[] {
  const longest = Math.max(
    0,
    ...queryResults.map((queryResult) => queryResult?.results?.length || 0)
  )
  const rows: Asset[] = []
  for (let index = 0; index < longest; index++) {
    queryResults.forEach((queryResult) => {
      const asset = queryResult?.results?.[index]
      if (asset) rows.push(asset)
    })
  }
  return rows
}

function transformMergedQueryResults(
  queryResults: QueryResult[],
  query: AssetQuery,
  sort?: AssetQuery['sort']
): PagedAssets {
  const size = toSize(query.size) || 21
  const requestedPage = toPage(query.page)
  const pageStart = (requestedPage - 1) * size
  const pageEnd = pageStart + size
  const uniqueResults = new Map<string, Asset>()

  const rows =
    sort?.by === 'relevance'
      ? interleaveResults(queryResults)
      : queryResults.flatMap((queryResult) => queryResult?.results || [])
  rows.forEach((asset: Asset, index: number) => {
    uniqueResults.set(asset?.id || `row-${index}`, asset)
  })

  const results = sortMergedResults(Array.from(uniqueResults.values()), sort)
  const rawResultsCount = rows.length
  const reportedTotalResults = queryResults.reduce(
    (sum, queryResult) =>
      sum + (queryResult?.totalResults || queryResult?.results?.length || 0),
    0
  )
  const totalResults =
    rawResultsCount > results.length && results.length < size
      ? (requestedPage - 1) * size + results.length
      : reportedTotalResults

  return {
    results: results.slice(pageStart, pageEnd),
    page: requestedPage + 1,
    totalPages: getTotalPages(totalResults, size),
    totalResults,
    aggregations: {}
  }
}

// one query on one node through ocean.js; undefined when it fails
async function runNodeQuery(
  cacheUri: string,
  query: NodeSearchQuery,
  signal?: AbortSignal
): Promise<QueryResult | undefined> {
  try {
    const result = await ProviderInstance.query(cacheUri, query, signal)
    return result && Array.isArray(result.results) ? result : undefined
  } catch (error) {
    logQueryError(error, `Metadata cache query failed for ${cacheUri}`)
  }
}

/**
 * Runs a DDO search on the nodes of `metadataCacheUri` (ocean.js `query`) and merges
 * their answers.
 */
export async function queryMetadata(
  query: AssetQuery,
  cancelToken: CancelToken
): Promise<PagedAssets> {
  const cacheUris = getMetadataCacheUris()
  if (cacheUris.length === 0) return
  if (toPage(query.page) * toSize(query.size) > MAX_RESULT_WINDOW) {
    return {
      results: [],
      page: toPage(query.page),
      totalPages: 0,
      totalResults: 0,
      aggregations: {}
    }
  }
  const signal = toAbortSignal(cancelToken)
  const cacheQueries = buildMetadataCacheQueries(cacheUris, query)
  const queryResults = (
    await Promise.all(
      cacheQueries.map(({ cacheUri, query }) =>
        runNodeQuery(cacheUri, query, signal)
      )
    )
  ).filter((queryResult): queryResult is QueryResult => Boolean(queryResult))

  if (queryResults.length === 0) return

  return cacheQueries.length === 1
    ? transformQueryResult(queryResults[0], query.page, query.size)
    : transformMergedQueryResults(queryResults, query, query.sort)
}

/**
 * The DDO of an asset, from the first node of `metadataCacheUri` that has it
 * (ocean.js `resolveDdo`).
 */
export async function getAsset(
  did: string,
  cancelToken: CancelToken
): Promise<any> {
  try {
    if (!isValidDid(did)) return
    const signal = toAbortSignal(cancelToken)
    const cacheUris = getMetadataCacheUris()
    const responses = await Promise.all(
      cacheUris.map(async (cacheUri) => {
        try {
          return (
            (await ProviderInstance.resolveDdo(cacheUri, did, signal)) ||
            undefined
          )
        } catch (error) {
          logQueryError(
            error,
            `Metadata cache asset lookup failed for ${cacheUri}`
          )
        }
      })
    )
    const responseData = responses.find(Boolean)
    if (!responseData) return

    const data = { ...responseData }
    return data
  } catch (error) {
    logQueryError(error, 'Asset lookup failed')
  }
}

export async function getAssetsFromDids(
  didList: string[],
  chainIds: number[],
  cancelToken: CancelToken
): Promise<Asset[]> {
  if (didList?.length === 0 || chainIds?.length === 0) return []

  try {
    const orderedDDOListByDIDList: Asset[] = []
    const baseQueryparams = {
      chainIds,
      filter: { ids: didList },
      ignorePurgatory: true,
      size: Math.max(didList.length, 1)
    } as BaseQueryParams
    const query = generateBaseQuery(baseQueryparams)
    const result = await queryMetadata(query, cancelToken)

    didList.forEach((did: string) => {
      const ddo = result?.results?.find((ddo: Asset) => ddo.id === did)
      if (ddo) orderedDDOListByDIDList.push(ddo)
    })
    return orderedDDOListByDIDList
  } catch (error) {
    LoggerInstance.error(error.message)
  }
}

// the three searches for the datasets that can run an algorithm: datasets that trust
// it, datasets that trust all algorithms, datasets that trust all publishers
function getTrustingDatasetQueries(
  algorithmId: string,
  serviceId: string,
  datasetChainId?: number
): AssetQuery[] {
  const sortOptions = {
    sortBy: SortTermOptions.Created,
    sortDirection: SortDirectionOptions.Descending
  }
  const trustFilters: AssetFilter[] = [
    { trustedAlgorithm: { did: algorithmId, serviceId } },
    { trustedAlgorithm: { did: '*', serviceId: '*' } },
    { trustedAlgorithmPublisher: '*' }
  ]
  return trustFilters.map((trustFilter) =>
    generateBaseQuery({
      chainIds: [datasetChainId],
      filter: { types: ['dataset'], nftStates: [State.Active], ...trustFilter },
      sortOptions
    } as BaseQueryParams)
  )
}

export async function getAlgorithmDatasetsForCompute(
  algorithmId: string,
  serviceId: string,
  datasetProviderUri: string,
  accountId: string,
  datasetChainId?: number,
  cancelToken?: CancelToken,
  tokenSymbolMap?: Record<string, string>
): Promise<AssetSelectionAsset[]> {
  const [query, query2, query3] = getTrustingDatasetQueries(
    algorithmId,
    serviceId,
    datasetChainId
  )
  const [res1, res2, res3] = await Promise.all([
    queryMetadata(query, cancelToken),
    queryMetadata(query2, cancelToken),
    queryMetadata(query3, cancelToken)
  ])

  // Combine results and deduplicate by ID
  const combined = [
    ...(res1?.results || []),
    ...(res2?.results || []),
    ...(res3?.results || [])
  ]

  const datasetsOnly = combined.filter(
    (asset) => asset?.credentialSubject?.metadata?.type === 'dataset'
  )

  const uniqueAssetsMap = new Map<string, any>()
  datasetsOnly.forEach((asset) => {
    if (!uniqueAssetsMap.has(asset.id)) {
      uniqueAssetsMap.set(asset.id, asset)
    }
  })
  const uniqueAssets = Array.from(uniqueAssetsMap.values())
  const datasets = await transformAssetToAssetSelection(
    datasetProviderUri,
    uniqueAssets,
    accountId,
    [],
    undefined,
    tokenSymbolMap
  )
  return datasets
}

function isAccountAllowed(ddo: any, accountId: string): boolean {
  const checkAllowList = (allowList: any[]): boolean => {
    // If not present or is empty, treat as unrestricted
    if (!allowList || allowList.length === 0) return true
    return allowList.some((allowEntry) => {
      if (allowEntry.type !== 'address' || !allowEntry.values) return false
      return allowEntry.values.some(
        (val) =>
          val.address === '*' ||
          val.address.toLowerCase() === accountId.toLowerCase()
      )
    })
  }

  const checkDenyList = (denyList: any[]): boolean => {
    if (!denyList || denyList.length === 0) return false
    return denyList.some((denyEntry) => {
      if (denyEntry.type !== 'address' || !denyEntry.values) return false
      return denyEntry.values.some(
        (val) =>
          val.address === '*' ||
          val.address.toLowerCase() === accountId.toLowerCase()
      )
    })
  }

  // Root credentials allow/deny
  if (ddo.credentials?.allow && !checkAllowList(ddo.credentials.allow)) {
    return false
  }
  if (ddo.credentials?.deny && checkDenyList(ddo.credentials.deny)) {
    return false
  }

  // Service level allow/deny: pass if undefined or empty
  const services = ddo.credentialSubject?.services || []
  const rootAllowsAllAddresses =
    Array.isArray(ddo.credentials?.allow) &&
    ddo.credentials.allow.some(
      (entry: any) =>
        entry.type === 'address' &&
        entry.values?.some((v: any) => v.address === '*')
    )
  for (const service of services) {
    const serviceAllow = service.credentials?.allow

    const hasAddressAllow =
      Array.isArray(serviceAllow) &&
      serviceAllow.some((entry: any) => entry.type === 'address')

    if (!hasAddressAllow && rootAllowsAllAddresses) {
      if (
        service.credentials?.deny &&
        checkDenyList(service.credentials.deny)
      ) {
        return false
      }
      continue
    }
    if (hasAddressAllow && !checkAllowList(serviceAllow)) {
      return false
    }

    if (service.credentials?.deny && checkDenyList(service.credentials.deny)) {
      return false
    }
  }

  return true
}

export async function getAlgorithmDatasetsForComputeSelection(
  algorithmId: string,
  serviceId: string,
  datasetProviderUri: string,
  accountId: string,
  datasetChainId?: number,
  cancelToken?: CancelToken,
  tokenSymbolMap?: Record<string, string>,
  algorithmAsset?: Asset
): Promise<AssetSelectionAsset[]> {
  const [query, query2, query3] = getTrustingDatasetQueries(
    algorithmId,
    serviceId,
    datasetChainId
  )
  const [res1, res2, res3] = await Promise.all([
    queryMetadata(query, cancelToken),
    queryMetadata(query2, cancelToken),
    queryMetadata(query3, cancelToken)
  ])

  // Combine results and deduplicate by ID
  const combined = [
    ...(res1?.results || []),
    ...(res2?.results || []),
    ...(res3?.results || [])
  ]
  const datasetsOnly = combined.filter(
    (asset) => asset?.credentialSubject?.metadata?.type === 'dataset'
  )
  const allowedDatasets = datasetsOnly.filter((asset) =>
    isAccountAllowed(asset, accountId)
  )
  const uniqueAssetsMap = new Map<string, any>()
  allowedDatasets.forEach((asset) => {
    if (!uniqueAssetsMap.has(asset.id)) {
      uniqueAssetsMap.set(asset.id, asset)
    }
  })

  const uniqueAssets = Array.from(uniqueAssetsMap.values())
  let datasets = await transformAssetToAssetSelectionDataset(
    datasetProviderUri,
    uniqueAssets,
    accountId,
    [],
    false,
    { algorithmDid: algorithmId, algorithmServiceId: serviceId },
    tokenSymbolMap
  )

  if (algorithmAsset) {
    datasets = datasets.map((selection) => {
      const dataset = uniqueAssets.find(
        (item: Asset) => item.id === selection.did
      ) as Asset | undefined
      const datasetService = dataset?.credentialSubject?.services?.find(
        (item) => item.id === selection.serviceId
      )
      if (!datasetService) return selection

      const trustedAlgorithm = getExplicitTrustedAlgorithm(
        datasetService,
        algorithmId,
        serviceId
      )
      if (!trustedAlgorithm) return selection

      const selectionDisabled = hasTrustedContainerChanged(
        trustedAlgorithm,
        algorithmAsset
      )

      if (selectionDisabled) {
        console.warn('[C2D container check] Dataset option disabled', {
          datasetDid: selection.did,
          datasetServiceId: selection.serviceId,
          algorithmDid: algorithmId,
          algorithmServiceId: serviceId
        })
      }

      return {
        ...selection,
        selectionDisabled,
        selectionDisabledReason: selectionDisabled
          ? CONTAINER_UPDATE_REQUIRED_MESSAGE
          : undefined
      }
    })
  }

  return datasets
}

export async function getPublishedAssets(
  accountId: string,
  chainIds: number[],
  cancelToken: CancelToken,
  ignorePurgatory = false,
  ignoreState = false,
  filtersList?: Filters,
  page?: number
): Promise<PagedAssets> {
  if (!accountId) return
  const selectedBlockchainChainIds = getSupportedBlockchainChainIds(filtersList)
  const effectiveChainIds =
    selectedBlockchainChainIds.length > 0
      ? chainIds.filter((chainId) =>
          selectedBlockchainChainIds.includes(chainId)
        )
      : chainIds
  const baseQueryParams = {
    chainIds: effectiveChainIds,
    filter: {
      ...parseFilters(filtersList, filterSets),
      owners: [accountId.toLowerCase()]
    },
    sortOptions: {
      sortBy: SortTermOptions.Created,
      sortDirection: SortDirectionOptions.Descending
    },
    ignorePurgatory,
    ignoreState,
    page: page || 1,
    size: 9
  } as BaseQueryParams

  const query = generateBaseQuery(baseQueryParams)
  try {
    const result = await queryMetadata(query, cancelToken)
    return result
  } catch (error) {
    logQueryError(error, 'Published assets query failed')
  }
}

interface RevenueServicePriceEntry {
  baseToken?: { address?: string; symbol?: string }
  price?: number | string
  token?: string | { address?: string; symbol?: string }
  tokenSymbol?: string
}

interface RevenueServiceStats {
  datatokenAddress?: string
  orders?: number
  price?: { tokenSymbol?: string }
  prices?: RevenueServicePriceEntry[]
  serviceId?: string
  symbol?: string
}

interface RevenueCredentialSubjectStats {
  price?: { tokenSymbol?: string }
}

function getRevenueNumber(value?: number | string): number {
  const parsed = typeof value === 'string' ? Number(value) : value
  return Number.isFinite(parsed) ? parsed : 0
}

function findRevenueAccessDetails(
  asset: Asset,
  serviceIndex: number,
  serviceId?: string,
  datatokenAddress?: string
): AccessDetails | undefined {
  const accessDetails = (asset as Asset & { accessDetails?: AccessDetails[] })
    ?.accessDetails

  return (
    accessDetails?.find(
      (details) =>
        details?.datatoken?.address &&
        datatokenAddress &&
        details.datatoken.address.toLowerCase() ===
          datatokenAddress.toLowerCase()
    ) ||
    accessDetails?.find(
      (details) =>
        details?.addressOrId &&
        serviceId &&
        details.addressOrId.toLowerCase() === serviceId.toLowerCase()
    ) ||
    accessDetails?.[serviceIndex]
  )
}

function findRevenueStats(
  asset: Asset,
  serviceIndex: number,
  serviceId?: string,
  datatokenAddress?: string
): RevenueServiceStats | undefined {
  const stats = (asset.indexedMetadata?.stats || []) as RevenueServiceStats[]

  return (
    stats.find(
      (entry) =>
        (serviceId && entry.serviceId === serviceId) ||
        (datatokenAddress &&
          entry.datatokenAddress?.toLowerCase() ===
            datatokenAddress.toLowerCase())
    ) || stats[serviceIndex]
  )
}

function getRevenueTokenSymbol(
  asset: Asset,
  serviceIndex: number,
  serviceStats?: RevenueServiceStats,
  accessDetails?: AccessDetails,
  tokenSymbolMap?: Record<string, string>
): string | undefined {
  const priceEntry = serviceStats?.prices?.[0]
  const credentialSubjectStats = (
    asset.credentialSubject as typeof asset.credentialSubject & {
      stats?: RevenueCredentialSubjectStats
    }
  )?.stats

  return (
    accessDetails?.baseToken?.symbol ||
    priceEntry?.baseToken?.symbol ||
    priceEntry?.tokenSymbol ||
    serviceStats?.price?.tokenSymbol ||
    credentialSubjectStats?.price?.tokenSymbol ||
    (asset.indexedMetadata?.stats?.[serviceIndex] as RevenueServiceStats)?.price
      ?.tokenSymbol ||
    resolveServiceTokenSymbol(
      asset,
      serviceIndex,
      serviceStats?.serviceId,
      tokenSymbolMap,
      serviceStats?.datatokenAddress
    )
  )
}

export function getAssetSalesAndRevenueByToken(
  asset: Asset,
  tokenSymbolMap?: Record<string, string>
): {
  totalOrders: number
  totalRevenue: number
  revenueByToken: { [symbol: string]: number }
} {
  let totalOrders = 0
  let totalRevenue = 0
  const revenueByToken: { [symbol: string]: number } = {}
  const services = asset.credentialSubject?.services || []
  const stats = (asset.indexedMetadata?.stats || []) as RevenueServiceStats[]
  const entries = services.length
    ? services.map((service, index) => ({
        datatokenAddress: service.datatokenAddress,
        index,
        serviceId: service.id
      }))
    : stats.map((entry, index) => ({
        datatokenAddress: entry.datatokenAddress,
        index,
        serviceId: entry.serviceId
      }))

  entries.forEach(({ datatokenAddress, index, serviceId }) => {
    const serviceStats = findRevenueStats(
      asset,
      index,
      serviceId,
      datatokenAddress
    )
    const accessDetails = findRevenueAccessDetails(
      asset,
      index,
      serviceId,
      serviceStats?.datatokenAddress || datatokenAddress
    )
    const orders = serviceStats?.orders || 0
    const priceEntry = serviceStats?.prices?.[0]
    const price = getRevenueNumber(accessDetails?.price ?? priceEntry?.price)
    const revenue = orders * price
    const tokenSymbol = getRevenueTokenSymbol(
      asset,
      index,
      serviceStats,
      accessDetails,
      tokenSymbolMap
    )

    totalOrders += orders
    totalRevenue += revenue
    if (!tokenSymbol) return
    if (!revenueByToken[tokenSymbol]) {
      revenueByToken[tokenSymbol] = 0
    }
    revenueByToken[tokenSymbol] += revenue
  })

  return { totalOrders, totalRevenue, revenueByToken }
}

export async function getUserSalesAndRevenue(
  accountId: string,
  chainIds: number[],
  filter?: Filters,
  cancelToken?: CancelToken,
  tokenSymbolMap?: Record<string, string>,
  ignorePurgatory = false,
  ignoreState = false
): Promise<{
  totalOrders: number
  totalRevenue: number
  revenueByToken: { [symbol: string]: number }
  revenueByNetwork: { [chainId: string]: { [symbol: string]: number } }
  results: Asset[]
}> {
  try {
    let page = 1
    let totalOrders = 0
    let totalRevenue = 0
    const revenueByToken: { [symbol: string]: number } = {}
    const revenueByNetwork: {
      [chainId: string]: { [symbol: string]: number }
    } = {}
    let assets: PagedAssets
    const allResults: Asset[] = []
    do {
      assets = await getPublishedAssets(
        accountId,
        chainIds,
        cancelToken || null,
        ignorePurgatory,
        ignoreState,
        filter,
        page
      )
      if (assets && assets.results) {
        assets.results.forEach((asset) => {
          const assetRevenue = getAssetSalesAndRevenueByToken(
            asset,
            tokenSymbolMap
          )
          totalOrders += assetRevenue.totalOrders
          totalRevenue += assetRevenue.totalRevenue
          Object.entries(assetRevenue.revenueByToken).forEach(
            ([symbol, amount]) => {
              if (!revenueByToken[symbol]) {
                revenueByToken[symbol] = 0
              }
              revenueByToken[symbol] += amount

              const chainId = asset.credentialSubject?.chainId?.toString()
              if (!chainId) return
              if (!revenueByNetwork[chainId]) revenueByNetwork[chainId] = {}
              if (!revenueByNetwork[chainId][symbol]) {
                revenueByNetwork[chainId][symbol] = 0
              }
              revenueByNetwork[chainId][symbol] += amount
            }
          )
        })
        allResults.push(...assets.results)
      }
      page++
    } while (
      assets &&
      assets.results &&
      assets.results?.length > 0 &&
      page <= assets.totalPages
    )

    return {
      totalOrders,
      totalRevenue,
      revenueByToken,
      revenueByNetwork,
      results: allResults
    }
  } catch (error) {
    LoggerInstance.error('Error in getUserSales', error.message)
    return {
      totalOrders: 0,
      totalRevenue: 0,
      revenueByToken: {},
      revenueByNetwork: {},
      results: []
    }
  }
}

// the orders of an account: as consumer, or as payer with `filterTerm` 'payer.keyword'
export async function getUserOrders(
  accountId: string,
  cancelToken: CancelToken,
  page?: number,
  filterTerm?: string
): Promise<PagedAssets> {
  // without an account there is no consumer/payer to filter on: an empty
  // filter is rejected by the node, so skip the request entirely
  if (!accountId) return
  const size = DEFAULT_PAGE_SIZE
  const requestedPage = toPage(page)
  // the node reads the first MAX_RESULT_WINDOW orders at most
  if (requestedPage * size > MAX_RESULT_WINDOW) return
  const filter = filterTerm?.startsWith('payer')
    ? { payer: accountId }
    : { consumer: accountId }
  const query: NodeSearchQuery = {
    type: 'orders',
    filter,
    page: requestedPage,
    size
  }
  try {
    const cacheUris = getMetadataCacheUris()
    if (cacheUris.length === 0) return
    const signal = toAbortSignal(cancelToken)
    const queryResults = (
      await Promise.all(
        cacheUris.map((cacheUri) => runNodeQuery(cacheUri, query, signal))
      )
    ).filter((queryResult): queryResult is QueryResult => Boolean(queryResult))
    if (queryResults.length === 0) return

    // nodes that index the same chain answer the same orders
    const uniqueOrders = new Map<string, any>()
    queryResults
      .flatMap((queryResult) => queryResult.results)
      .forEach((order, index) =>
        uniqueOrders.set(order?.orderId || order?.id || `${index}`, order)
      )
    const results = Array.from(uniqueOrders.values())
    const isEveryOrderLoaded =
      requestedPage === 1 &&
      queryResults.every(
        (queryResult) =>
          queryResult.results.length >= (queryResult.totalResults || 0)
      )
    const totalResults = isEveryOrderLoaded
      ? results.length
      : Math.max(
          ...queryResults.map((queryResult) => queryResult.totalResults || 0)
        )
    return {
      results,
      page: requestedPage + 1,
      totalPages: getTotalPages(totalResults, size),
      totalResults,
      aggregations: {}
    }
  } catch (error) {
    logQueryError(error, 'User orders query failed')
  }
}

export async function getDownloadAssets(
  dtList: string[],
  chainIds: number[],
  cancelToken: CancelToken,
  ignoreState = false,
  page?: number,
  orderTimestampsByDatatoken: Record<string, number> = {},
  orderIdsByDatatoken: Record<string, string> = {}
): Promise<{ downloadedAssets: DownloadedAsset[]; totalResults: number }> {
  const uniqueDatatokens = [
    ...new Map(
      dtList
        .filter((datatokenAddress) => !!datatokenAddress)
        .map((datatokenAddress) => [
          datatokenAddress.toLowerCase(),
          datatokenAddress
        ])
    ).values()
  ]

  if (uniqueDatatokens.length === 0 || chainIds?.length === 0) {
    return { downloadedAssets: [], totalResults: 0 }
  }

  const baseQueryparams = {
    chainIds,
    filter: {
      datatokenAddresses: uniqueDatatokens,
      serviceTypes: ['access'],
      indexedOnly: true
    },
    ignorePurgatory: true,
    ignoreState,
    size: uniqueDatatokens.length
  } as BaseQueryParams
  const query = generateBaseQuery(baseQueryparams)
  try {
    const result = await queryMetadata(query, cancelToken)
    let downloadedAssets: DownloadedAsset[] = []
    const downloadedDatatokens = new Set(
      uniqueDatatokens.map((datatokenAddress) => datatokenAddress.toLowerCase())
    )

    if (result) {
      downloadedAssets = result?.results
        ?.map((asset) => {
          const timestampStr =
            asset?.indexedMetadata?.event?.datetime ??
            asset?.indexedMetadata?.nft?.created

          const timestamp = timestampStr
            ? new Date(timestampStr).getTime()
            : Date.now()
          const downloadedServices =
            asset?.credentialSubject?.services
              ?.map((service, serviceIndex) => {
                const stats = asset?.indexedMetadata?.stats?.find(
                  (entry) =>
                    entry?.datatokenAddress?.toLowerCase() ===
                    service?.datatokenAddress?.toLowerCase()
                )

                return {
                  datatokenAddress: service.datatokenAddress,
                  datatokenSymbol: stats?.symbol,
                  orderId:
                    orderIdsByDatatoken[service.datatokenAddress.toLowerCase()],
                  serviceId: service.id,
                  serviceIndex,
                  serviceName: service.name,
                  serviceTimestamp:
                    orderTimestampsByDatatoken[
                      service.datatokenAddress.toLowerCase()
                    ],
                  serviceType: service.type
                }
              })
              .filter((service) =>
                downloadedDatatokens.has(service.datatokenAddress.toLowerCase())
              ) || []

          const serviceTimestamps = downloadedServices
            .map((service) => service.serviceTimestamp || 0)
            .filter(Boolean)
          const latestServiceTimestamp = serviceTimestamps.length
            ? Math.max(...serviceTimestamps) * 1000
            : timestamp

          return {
            asset,
            networkId: asset?.credentialSubject?.chainId,
            dtSymbol:
              downloadedServices.length === 1
                ? downloadedServices[0].datatokenSymbol
                : `${downloadedServices.length} services`,
            downloadedServices,
            timestamp: latestServiceTimestamp
          }
        })
        .sort((a, b) => b.timestamp - a.timestamp)
    }

    const pageSize = 9
    const currentPage = Math.max(Number(page) || 1, 1)
    const paginatedAssets = downloadedAssets.slice(
      (currentPage - 1) * pageSize,
      currentPage * pageSize
    )

    return {
      downloadedAssets: paginatedAssets,
      totalResults: downloadedAssets.length
    }
  } catch (error) {
    if (axios.isCancel(error)) {
      LoggerInstance.log(error.message)
    } else {
      LoggerInstance.error(error.message)
    }
  }
}

export async function getTagsList(
  chainIds: number[],
  cancelToken: CancelToken
): Promise<string[]> {
  const { filter } = generateBaseQuery({ chainIds } as BaseQueryParams)
  const query: NodeSearchQuery = { type: 'tags', filter, size: 1000 }

  try {
    const signal = toAbortSignal(cancelToken)
    const queryResults = (
      await Promise.all(
        getMetadataCacheUris().map((cacheUri) =>
          runNodeQuery(cacheUri, query, signal)
        )
      )
    ).filter((queryResult): queryResult is QueryResult => Boolean(queryResult))

    if (queryResults.length === 0) {
      return []
    }
    const tagsSet: Set<string> = new Set()
    queryResults.forEach((items) => {
      items.results?.forEach((item: { tag?: string }) => {
        if (item?.tag) tagsSet.add(item.tag)
      })
    })
    const uniqueTagsList = Array.from(tagsSet).sort()
    return uniqueTagsList
  } catch (error) {
    logQueryError(error, 'Tags query failed')
  }
}
