import { SortTermOptions } from '../../../@types/aquarius/SearchQuery'

// the most sold assets of the same owner or with the same tags, other than this one
export function generateQuery(
  chainIds: number[],
  nftAddress: string,
  size: number,
  tags?: string[],
  owner?: string
): BaseQueryParams {
  return {
    chainIds,
    size,
    filter: {
      excludeNftAddresses: [nftAddress],
      ...(tags ? { tags } : {}),
      ...(owner ? { owners: [owner] } : {})
    },
    sortOptions: {
      sortBy: SortTermOptions.Orders
    }
  }
}
