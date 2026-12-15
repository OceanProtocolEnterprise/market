// The search of a market page; generateBaseQuery adds the market defaults
interface BaseQueryParams {
  chainIds?: number[]
  filter?: import('@oceanprotocol/lib').AssetFilter
  // starts at 1
  page?: number
  size?: number
  sortOptions?: SortOptions
  ignorePurgatory?: boolean
  ignoreState?: boolean
}
