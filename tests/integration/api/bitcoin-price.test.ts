import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { GET } from '@/app/api/bitcoin-price/route'

/**
 * Integration tests for GET /api/bitcoin-price endpoint
 * 
 * Tests the cache-aside architecture that reads Bitcoin price from Supabase cache:
 * - Primary: RPC function call to get_latest_bitcoin_price()
 * - Fallback: Direct table query if RPC fails
 * - Staleness detection: isStale flag when data >60 minutes old
 */

// Mock Supabase client module
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(),
}))

// Mock the server Supabase client
vi.mock('@/lib/supabase', () => ({
  createServerSupabaseClient: vi.fn(),
}))

/**
 * Helper function to create mock Bitcoin price data
 * @param ageMinutes - Age of the price data in minutes
 * @param price - Bitcoin price (default: 45000)
 * @param source - Data source (default: 'diadata')
 */
function createMockPriceData(ageMinutes: number, price: number = 45000, source: string = 'diadata') {
  return {
    price,
    source,
    created_at: new Date(Date.now() - ageMinutes * 60 * 1000).toISOString(),
    age_minutes: ageMinutes,
    currency: 'USD',
  }
}

/**
 * Helper function to create mock fallback price record (without age_minutes field)
 * @param ageMinutes - Age of the price data in minutes
 * @param price - Bitcoin price (default: 45000)
 * @param source - Data source (default: 'diadata')
 */
function createMockPriceRecord(ageMinutes: number, price: number = 45000, source: string = 'diadata') {
  return {
    price,
    source,
    created_at: new Date(Date.now() - ageMinutes * 60 * 1000).toISOString(),
    currency: 'USD',
  }
}

describe('GET /api/bitcoin-price - Integration Tests', () => {
  let mockSupabaseClient: any
  let mockRpc: any
  let mockFrom: any
  let mockSelect: any
  let mockEq: any
  let mockOrder: any
  let mockLimit: any
  let mockSingle: any

  beforeEach(async () => {
    // Reset all mocks before each test
    vi.clearAllMocks()

    // Build chainable mock for direct query: from().select().eq().order().limit().single()
    mockSingle = vi.fn()
    mockLimit = vi.fn(() => ({ single: mockSingle }))
    mockOrder = vi.fn(() => ({ limit: mockLimit }))
    mockEq = vi.fn(() => ({ order: mockOrder }))
    mockSelect = vi.fn(() => ({ eq: mockEq }))
    mockFrom = vi.fn(() => ({ select: mockSelect }))

    // Mock RPC function
    mockRpc = vi.fn()

    // Create mock Supabase client with both methods
    mockSupabaseClient = {
      rpc: mockRpc,
      from: mockFrom,
    }

    // Mock the createServerSupabaseClient function to return our mock client
    const { createServerSupabaseClient } = await import('@/lib/supabase')
    vi.mocked(createServerSupabaseClient).mockReturnValue(mockSupabaseClient)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('Successful Price Retrieval', () => {
    it('should return fresh Bitcoin price data when RPC succeeds (age < 60 minutes)', async () => {
      // Arrange: Mock RPC response with fresh data (30 minutes old)
      const mockPriceData = createMockPriceData(30, 45000.50)

      mockRpc.mockResolvedValue({
        data: [mockPriceData], // RPC returns array
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify response structure and values
      expect(response.status).toBe(200)
      expect(data).toMatchObject({
        price: 45000.50,
        source: 'diadata',
        isStale: false, // Fresh data
      })
      expect(data.ageMinutes).toBeLessThan(60)
      expect(data.timestamp).toBeDefined()

      // Verify RPC was called with correct parameters
      expect(mockRpc).toHaveBeenCalledWith('get_latest_bitcoin_price', {
        p_currency: 'USD',
      })
      expect(mockRpc).toHaveBeenCalledTimes(1)

      // Verify fallback query was NOT called
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('should return stale Bitcoin price data with isStale flag when data is old (age > 60 minutes)', async () => {
      // Arrange: Mock RPC response with stale data (120 minutes old)
      const mockPriceData = createMockPriceData(120, 44800.75)

      mockRpc.mockResolvedValue({
        data: [mockPriceData],
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify isStale flag is true
      expect(response.status).toBe(200)
      expect(data).toMatchObject({
        price: 44800.75,
        source: 'diadata',
        isStale: true, // Stale data
      })
      expect(data.ageMinutes).toBeGreaterThan(60)
      expect(data.timestamp).toBeDefined()

      // Verify RPC was called
      expect(mockRpc).toHaveBeenCalledWith('get_latest_bitcoin_price', {
        p_currency: 'USD',
      })
    })

    it('should return Bitcoin price at exactly 60 minutes as not stale', async () => {
      // Arrange: Edge case - exactly 60 minutes old
      const mockPriceData = createMockPriceData(60, 45200.00)

      mockRpc.mockResolvedValue({
        data: [mockPriceData],
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: At exactly 60 minutes, should NOT be stale (boundary condition)
      expect(response.status).toBe(200)
      expect(data.isStale).toBe(false)
      expect(data.ageMinutes).toBe(60)
    })
  })

  describe('Fallback Mechanism', () => {
    it('should use fallback direct query when RPC function fails', async () => {
      // Arrange: Mock RPC to throw error (triggers catch block)
      mockRpc.mockRejectedValue(new Error('RPC function not found'))

      // Mock successful fallback direct query
      const mockPriceRecord = createMockPriceRecord(15, 46000.25)

      mockSingle.mockResolvedValue({
        data: mockPriceRecord,
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify fallback succeeded
      expect(response.status).toBe(200)
      expect(data).toMatchObject({
        price: 46000.25,
        source: 'diadata',
        isStale: false,
      })

      // Verify RPC was attempted first
      expect(mockRpc).toHaveBeenCalledWith('get_latest_bitcoin_price', {
        p_currency: 'USD',
      })

      // Verify fallback query was executed
      expect(mockFrom).toHaveBeenCalledWith('bitcoin_prices')
      expect(mockSelect).toHaveBeenCalledWith('*')
      expect(mockEq).toHaveBeenCalledWith('currency', 'USD')
      expect(mockOrder).toHaveBeenCalledWith('created_at', { ascending: false })
      expect(mockLimit).toHaveBeenCalledWith(1)
    })

    it('should calculate age correctly in fallback query using created_at field', async () => {
      // Arrange: RPC throws error, fallback succeeds with old data
      mockRpc.mockRejectedValue(new Error('RPC error'))

      const mockPriceRecord = createMockPriceRecord(90, 45500.00)

      mockSingle.mockResolvedValue({
        data: mockPriceRecord,
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify age calculation from created_at
      expect(response.status).toBe(200)
      expect(data.ageMinutes).toBeGreaterThan(89)
      expect(data.ageMinutes).toBeLessThan(91)
      expect(data.isStale).toBe(true) // Should be stale (>60 min)
    })
  })

  describe('Error Handling', () => {
    it('should return 500 error when both RPC and fallback query fail', async () => {
      // Arrange: Both methods fail
      mockRpc.mockRejectedValue(new Error('RPC function error'))

      mockSingle.mockResolvedValue({
        data: null,
        error: { message: 'Database query failed' },
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify error response
      expect(response.status).toBe(500)
      expect(data.error).toBeDefined()
      expect(data.error).toContain('Failed to fetch')

      // Verify both methods were attempted
      expect(mockRpc).toHaveBeenCalledTimes(1)
      expect(mockFrom).toHaveBeenCalledTimes(1)
    })

    it('should return 503 error when no price data exists in cache', async () => {
      // Arrange: RPC returns empty array
      mockRpc.mockResolvedValue({
        data: [],
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify 503 response (service unavailable)
      expect(response.status).toBe(503)
      expect(data.error).toBeDefined()
      expect(data.error).toContain('No price data available')

      // Verify RPC was called
      expect(mockRpc).toHaveBeenCalledTimes(1)
      // Fallback is not called when RPC succeeds but returns empty data
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('should handle RPC returning error object', async () => {
      // Arrange: RPC returns with error (not exception)
      mockRpc.mockResolvedValue({
        data: null,
        error: { message: 'Database connection failed' },
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify error response
      expect(response.status).toBe(500)
      expect(data.error).toBeDefined()

      // Verify only RPC was called (no fallback when error property is set)
      expect(mockRpc).toHaveBeenCalledTimes(1)
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('should handle network timeout or Supabase client errors', async () => {
      // Arrange: Simulate network error that throws
      mockRpc.mockRejectedValue(new Error('Network timeout'))

      // Fallback also fails
      mockSingle.mockRejectedValue(new Error('Connection refused'))

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify error handling
      expect(response.status).toBe(500)
      expect(data.error).toBeDefined()
    })
  })

  describe('Response Format Validation', () => {
    it('should return all required fields in correct format', async () => {
      // Arrange: Mock complete response
      const mockTimestamp = new Date(Date.now() - 25 * 60 * 1000).toISOString()
      const mockPriceData = {
        price: 47250.99,
        source: 'diadata',
        created_at: mockTimestamp,
        age_minutes: 25,
        currency: 'USD',
      }

      mockRpc.mockResolvedValue({
        data: [mockPriceData],
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify all required fields exist
      expect(data).toHaveProperty('price')
      expect(data).toHaveProperty('source')
      expect(data).toHaveProperty('timestamp')
      expect(data).toHaveProperty('ageMinutes')
      expect(data).toHaveProperty('isStale')

      // Verify field types
      expect(typeof data.price).toBe('number')
      expect(typeof data.source).toBe('string')
      expect(typeof data.timestamp).toBe('string')
      expect(typeof data.ageMinutes).toBe('number')
      expect(typeof data.isStale).toBe('boolean')

      // Verify timestamp is valid ISO string
      expect(() => new Date(data.timestamp)).not.toThrow()
    })

    it('should preserve price precision to 2 decimal places', async () => {
      // Arrange: Mock price with high precision
      const mockPriceData = {
        price: 44999.123456789,
        source: 'diadata',
        created_at: new Date().toISOString(),
        age_minutes: 10,
        currency: 'USD',
      }

      mockRpc.mockResolvedValue({
        data: [mockPriceData],
        error: null,
      })

      // Act: Call the endpoint
      const response = await GET()
      const data = await response.json()

      // Assert: Verify price precision is maintained
      expect(data.price).toBeCloseTo(44999.12, 2)
    })
  })

  describe('Currency Parameter', () => {
    it('should always query for USD currency', async () => {
      // Arrange
      mockRpc.mockResolvedValue({
        data: [{
          price: 45000,
          source: 'diadata',
          created_at: new Date().toISOString(),
          age_minutes: 20,
          currency: 'USD',
        }],
        error: null,
      })

      // Act
      await GET()

      // Assert: Verify USD is always used
      expect(mockRpc).toHaveBeenCalledWith('get_latest_bitcoin_price', {
        p_currency: 'USD',
      })
    })

    it('should query USD in fallback query', async () => {
      // Arrange: RPC throws error to trigger fallback
      mockRpc.mockRejectedValue(new Error('RPC Error'))

      mockSingle.mockResolvedValue({
        data: {
          price: 45000,
          source: 'diadata',
          created_at: new Date().toISOString(),
          currency: 'USD',
        },
        error: null,
      })

      // Act
      await GET()

      // Assert: Verify fallback queries for USD
      expect(mockEq).toHaveBeenCalledWith('currency', 'USD')
    })
  })
})
