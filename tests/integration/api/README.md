# API Integration Tests

This directory contains integration tests for API endpoints that interact with external services and databases.

## Bitcoin Price Endpoint Tests

**File:** `bitcoin-price.test.ts`

Tests the `/api/bitcoin-price` GET endpoint which implements a cache-aside architecture:
- Reads Bitcoin price from Supabase database cache
- Uses RPC function as primary method
- Falls back to direct query if RPC fails
- Detects stale data (>60 minutes old)

### Test Coverage

#### 1. Successful Price Retrieval
- ✅ Fresh data retrieval (age < 60 minutes)
- ✅ Stale data detection (age > 60 minutes)
- ✅ Boundary condition testing (exactly 60 minutes)

#### 2. Fallback Mechanism
- ✅ RPC failure with successful fallback query
- ✅ Age calculation from `created_at` field in fallback

#### 3. Error Handling
- ✅ Both RPC and fallback failure
- ✅ Empty cache (no data available)
- ✅ Malformed response handling
- ✅ Network/connection errors

#### 4. Response Validation
- ✅ Required fields presence and types
- ✅ Price precision handling
- ✅ ISO timestamp format

#### 5. Currency Handling
- ✅ USD currency parameter in RPC
- ✅ USD currency filtering in fallback

### Mocking Strategy

**Supabase Client:**
- Mock `createClient` from `@supabase/supabase-js`
- Mock both `rpc()` and `from()` methods
- Chainable query builder for fallback: `from().select().eq().order().limit().single()`

**No External API Calls:**
- Tests are fully isolated
- No real database connections
- Deterministic and fast execution

### Running Tests

```bash
# Run all integration tests
npm run test:integration

# Run only bitcoin-price tests
npm run test:integration -- bitcoin-price

# Run with coverage
npm run test:integration -- --coverage
```

### Adding New API Integration Tests

When adding tests for new API endpoints:

1. **Create test file** in `tests/integration/api/`
2. **Mock external dependencies** (databases, third-party APIs)
3. **Test success and failure paths**
4. **Validate response format**
5. **Follow naming convention:** `{endpoint-name}.test.ts`

### Best Practices

- ✅ Use descriptive test names explaining what's being tested
- ✅ Test one behavior per test case
- ✅ Mock external dependencies to avoid flakiness
- ✅ Assert both success responses and error states
- ✅ Validate response structure and data types
- ❌ Don't test implementation details
- ❌ Don't make real external API calls in tests
- ❌ Don't depend on test execution order

### Related Documentation

- `/BITCOIN_PRICE_CACHE_SETUP.md` - Architecture documentation
- `/scripts/test-bitcoin-price-update.sh` - Manual testing script
- `/vitest.config.ts` - Test configuration