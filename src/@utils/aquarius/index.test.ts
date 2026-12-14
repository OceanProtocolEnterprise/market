import { ProviderInstance } from '@oceanprotocol/lib'
import {
  SortDirectionOptions,
  SortTermOptions
} from '../../@types/aquarius/SearchQuery'
import {
  parseFilters,
  generateBaseQuery,
  getWhitelistFilter,
  sortMergedResults,
  queryMetadata,
  getAsset,
  getUserOrders,
  getTagsList,
  toNodeSort,
  getAlgorithmDatasetsForComputeSelection
} from '.'
import { getAlgorithmAllowlistQuery } from '../compute'
import { Asset } from 'src/@types/Asset'
import { State } from 'src/@types/ddo/State'
import {
  metadataCacheUri,
  nodeUriIndex,
  dataspace,
  allowDynamicPricing
} from '../../../app.config.cjs'

// ocean.js loads libp2p (ESM only), which jest cannot require: mock the calls we use
jest.mock('@oceanprotocol/lib', () => ({
  LoggerInstance: { log: jest.fn(), error: jest.fn(), warn: jest.fn() },
  ProviderInstance: { query: jest.fn(), resolveDdo: jest.fn() }
}))

jest.mock('../../../app.config.cjs', () => ({
  ...jest.requireActual('../../../app.config.cjs'),
  metadataCacheUri: ['https://node-a.example.com'],
  nodeUriIndex: ['https://node-a.example.com']
}))

const appConfig = jest.requireMock('../../../app.config.cjs')
const queryMock = ProviderInstance.query as jest.Mock
const resolveDdoMock = ProviderInstance.resolveDdo as jest.Mock
const cacheUris = (
  Array.isArray(metadataCacheUri) ? metadataCacheUri : [metadataCacheUri]
).map((uri: string) => uri.trim().replace(/\/+$/, ''))

// the defaults that generateBaseQuery adds to every asset search
function defaultFilter() {
  const whitelist = getWhitelistFilter()
  return {
    versions: ['5.0.0'],
    ...(allowDynamicPricing === 'true' ? {} : { excludePriceTypes: ['pool'] }),
    ...(nodeUriIndex?.length > 0 ? { serviceEndpoints: nodeUriIndex } : {}),
    ...(dataspace ? { dataspace } : {}),
    ...(whitelist ? { anyOf: [whitelist] } : {})
  }
}

describe('@utils/aquarius', () => {
  beforeEach(() => {
    queryMock.mockReset()
    resolveDdoMock.mockReset()
  })

  test('parseFilters maps the filter panel to node filters', () => {
    const filter = parseFilters(
      {
        accessType: ['compute'],
        serviceType: ['dataset'],
        priceType: ['fixedrate'],
        filterSet: ['mobility', 'industry'],
        assetState: ['0', '4', '5'],
        nodeUriIndex: ['https://node.example.com'],
        supportedBlockchain: ['11155111']
      },
      { mobility: ['cars', 'traffic'], industry: ['traffic', 'iot'] }
    )
    expect(filter).toStrictEqual({
      serviceTypes: ['compute'],
      types: ['dataset'],
      priceTypes: ['fixedrate'],
      tags: ['cars', 'traffic', 'iot'],
      nftStates: [0, 4, 5],
      serviceEndpoints: ['https://node.example.com']
    })
  })

  test('parseFilters turns the time filter into createdAfter', () => {
    const before = Date.now()
    const { createdAfter } = parseFilters({ filterTime: ['86400000'] }, {})
    const created = Date.parse(createdAfter)
    expect(created).toBeLessThanOrEqual(before - 86400000 + 1000)
    expect(created).toBeGreaterThanOrEqual(before - 86400000 - 1000)
  })

  test('generateBaseQuery adds the market defaults', () => {
    expect(generateBaseQuery({ chainIds: [1, 3] })).toStrictEqual({
      type: 'assets',
      filter: { ...defaultFilter(), chainIds: [1, 3] },
      page: 1,
      size: 1000
    })
  })

  test('generateBaseQuery maps purgatory, state, paging and invalid chains', () => {
    const query = generateBaseQuery({
      chainIds: [undefined, 10],
      ignorePurgatory: true,
      ignoreState: true,
      page: 3,
      size: 20000
    })
    expect(query.filter.chainIds).toStrictEqual([10])
    expect(query.filter.includePurgatory).toBe(true)
    expect(query.filter.includeUnlisted).toBe(true)
    expect(query.page).toBe(3)
    expect(query.size).toBe(10000)
  })

  test('generateBaseQuery keeps the service endpoints of the caller', () => {
    const query = generateBaseQuery({
      filter: { serviceEndpoints: ['https://other.example.com'] }
    })
    expect(query.filter.serviceEndpoints).toStrictEqual([
      'https://other.example.com'
    ])
    expect(generateBaseQuery({}, true).filter.serviceEndpoints).toBeUndefined()
  })

  test('generateBaseQuery maps the sort options', () => {
    expect(
      generateBaseQuery({
        chainIds: [1, 3],
        sortOptions: {
          sortBy: SortTermOptions.Created,
          sortDirection: SortDirectionOptions.Ascending
        }
      }).sort
    ).toStrictEqual({ by: 'created', order: 'asc' })
    expect(toNodeSort({ sortBy: SortTermOptions.Relevance })).toStrictEqual({
      by: 'relevance',
      order: 'desc'
    })
    expect(toNodeSort({ sortBy: SortTermOptions.Price })?.by).toBe('price')
    expect(toNodeSort(undefined)).toBeUndefined()
  })

  test('sortMergedResults sorts created assets by time across chains', () => {
    const olderOpAsset = {
      id: 'op-sepolia',
      indexedMetadata: {
        event: {
          block: 44114188,
          datetime: '2026-05-29T05:01:56.000Z'
        }
      }
    } as Asset
    const newerEthAsset = {
      id: 'eth-sepolia',
      indexedMetadata: {
        event: {
          block: 10567100,
          datetime: '2026-06-01T10:00:00.000Z'
        }
      }
    } as Asset

    expect(
      sortMergedResults([olderOpAsset, newerEthAsset], {
        by: 'created',
        order: 'desc'
      }).map((asset) => asset.id)
    ).toStrictEqual(['eth-sepolia', 'op-sepolia'])
  })

  test('queryMetadata runs the query through ocean.js', async () => {
    const asset = { id: 'did:ope:1' }
    queryMock.mockResolvedValue({ results: [asset], totalResults: 42 })
    const query = generateBaseQuery({ chainIds: [1], page: 2, size: 21 })

    const result = await queryMetadata(query, undefined)

    expect(queryMock).toHaveBeenCalled()
    const [uri, sentQuery] = queryMock.mock.calls[0]
    expect(cacheUris).toContain(uri)
    expect(sentQuery.type).toBe('assets')
    expect(sentQuery.filter.chainIds).toStrictEqual([1])
    expect(sentQuery).not.toHaveProperty('query')
    expect(sentQuery).not.toHaveProperty('from')
    expect(result.results).toStrictEqual([asset])
    expect(result.totalResults).toBe(42)
  })

  test('generateBaseQuery keeps an empty chain selection as match-none', () => {
    expect(generateBaseQuery({ chainIds: [] }).filter.chainIds).toStrictEqual(
      []
    )
    expect(generateBaseQuery({}).filter).not.toHaveProperty('chainIds')
  })

  test('queryMetadata skips pages beyond the result window', async () => {
    const result = await queryMetadata(
      generateBaseQuery({ page: 101, size: 100 }),
      undefined
    )
    expect(queryMock).not.toHaveBeenCalled()
    expect(result.results).toStrictEqual([])
    expect(result.totalPages).toBe(0)

    queryMock.mockResolvedValue({ results: [], totalResults: 50000 })
    const lastPage = await queryMetadata(
      generateBaseQuery({ page: 100, size: 100 }),
      undefined
    )
    expect(queryMock).toHaveBeenCalled()
    expect(lastPage.totalPages).toBe(100)
  })

  describe('with two caches', () => {
    const nodeA = 'https://node-a.example.com'
    const nodeB = 'https://node-b.example.com'
    const asset = (id: string, datetime: string) =>
      ({ id, indexedMetadata: { event: { datetime } } } as Asset)
    const rowsByNode = {
      [nodeA]: [
        asset('a1', '2026-01-06T00:00:00.000Z'),
        asset('a2', '2026-01-04T00:00:00.000Z'),
        asset('a3', '2026-01-02T00:00:00.000Z')
      ],
      [nodeB]: [
        asset('b1', '2026-01-05T00:00:00.000Z'),
        asset('b2', '2026-01-03T00:00:00.000Z'),
        asset('b3', '2026-01-01T00:00:00.000Z')
      ]
    }

    beforeEach(() => {
      appConfig.metadataCacheUri = [nodeA, nodeB]
      appConfig.nodeUriIndex = [nodeA, nodeB]
      queryMock.mockImplementation(async (uri: string) => ({
        results: rowsByNode[uri],
        totalResults: rowsByNode[uri].length
      }))
    })

    afterEach(() => {
      appConfig.metadataCacheUri = [nodeA]
      appConfig.nodeUriIndex = [nodeA]
    })

    test('queryMetadata merges and pages the sorted rows', async () => {
      const result = await queryMetadata(
        generateBaseQuery({
          page: 2,
          size: 2,
          sortOptions: { sortBy: SortTermOptions.Created }
        }),
        undefined
      )

      const sentQueries = queryMock.mock.calls.map(([, query]) => query)
      expect(sentQueries.map(({ page, size }) => [page, size])).toStrictEqual([
        [1, 4],
        [1, 4]
      ])
      expect(result.results.map(({ id }) => id)).toStrictEqual(['a2', 'b2'])
      expect(result.totalResults).toBe(6)
      expect(result.totalPages).toBe(3)
    })

    test('queryMetadata keeps each node ranking for relevance', async () => {
      const result = await queryMetadata(
        generateBaseQuery({
          size: 4,
          sortOptions: { sortBy: SortTermOptions.Relevance }
        }),
        undefined
      )
      expect(result.results.map(({ id }) => id)).toStrictEqual([
        'a1',
        'b1',
        'a2',
        'b2'
      ])
    })

    test('getUserOrders counts orders that several nodes return once', async () => {
      queryMock.mockResolvedValue({
        results: [{ orderId: '0x1' }, { orderId: '0x2' }],
        totalResults: 2
      })
      const orders = await getUserOrders('0xabc', undefined, 1)
      expect(orders.results).toHaveLength(2)
      expect(orders.totalResults).toBe(2)
    })
  })

  test('queryMetadata returns undefined when every node fails', async () => {
    queryMock.mockRejectedValue(new Error('Query failed: 400'))
    const result = await queryMetadata(generateBaseQuery({}), undefined)
    expect(result).toBeUndefined()
  })

  test('getAsset resolves the DDO through ocean.js', async () => {
    const did =
      'did:ope:0c184915b07b44c888d468be85a9b28253e80070e5294b1aaed81c2f0264e430'
    resolveDdoMock.mockResolvedValue({ id: did })
    expect(await getAsset(did, undefined)).toStrictEqual({ id: did })
    expect(resolveDdoMock.mock.calls[0][1]).toBe(did)
  })

  test('getAsset returns undefined when no node has the DDO', async () => {
    const did =
      'did:ope:0c184915b07b44c888d468be85a9b28253e80070e5294b1aaed81c2f0264e430'
    resolveDdoMock.mockResolvedValue(null)
    expect(await getAsset(did, undefined)).toBeUndefined()
  })

  test('getUserOrders queries the orders of the consumer or payer', async () => {
    queryMock.mockResolvedValue({
      results: [{ orderId: '0x1' }],
      totalResults: 1
    })
    await getUserOrders('0xabc', undefined, 1)
    expect(queryMock.mock.calls[0][1]).toStrictEqual({
      type: 'orders',
      filter: { consumer: '0xabc' },
      page: 1,
      size: 1000
    })

    queryMock.mockClear()
    await getUserOrders('0xabc', undefined, 2, 'payer.keyword')
    expect(queryMock.mock.calls[0][1].filter).toStrictEqual({ payer: '0xabc' })

    queryMock.mockClear()
    expect(await getUserOrders('0xabc', undefined, 11)).toBeUndefined()
    expect(queryMock).not.toHaveBeenCalled()
  })

  test('getUserOrders skips the request when no account is given', async () => {
    queryMock.mockResolvedValue({
      results: [{ orderId: '0x1' }],
      totalResults: 1
    })
    expect(await getUserOrders(undefined, undefined, 1)).toBeUndefined()
    expect(await getUserOrders('', undefined, 1)).toBeUndefined()
    expect(queryMock).not.toHaveBeenCalled()
  })

  test('getTagsList reads the tags answer of the node', async () => {
    queryMock.mockResolvedValue({
      results: [
        { tag: 'weather', count: 3 },
        { tag: 'ai', count: 1 }
      ],
      totalResults: 2
    })
    expect(await getTagsList([1], undefined)).toStrictEqual(['ai', 'weather'])
    expect(queryMock.mock.calls[0][1].type).toBe('tags')
  })

  test('the compute wizard offers active datasets only', async () => {
    queryMock.mockResolvedValue({ results: [], totalResults: 0 })
    await getAlgorithmDatasetsForComputeSelection(
      'did:ope:algo',
      'algo-service',
      'https://node-a.example.com',
      '0x0000000000000000000000000000000000000001',
      11155111
    )
    expect(queryMock).toHaveBeenCalledTimes(3)
    queryMock.mock.calls.forEach(([, query]) => {
      expect(query.filter.nftStates).toStrictEqual([State.Active])
    })
  })

  test('the compute wizard offers active algorithms only', () => {
    const query = getAlgorithmAllowlistQuery([], [], 11155111, true)
    expect(query.filter.types).toStrictEqual(['algorithm'])
    expect(query.filter.nftStates).toStrictEqual([State.Active])
  })
})
