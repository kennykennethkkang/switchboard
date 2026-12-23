Speed up all twelve exports in src/kernels.ts. Keep their signatures and exact answers for every valid input. The comments give the limits and CPU budgets. Leave inputs untouched.

Indices start at zero. Ranges [l,r) are nonempty and exclude r. All numbers are integers. Return arrays in input order. Graph edges are indexed in input order. Budgets include construction and all calls, measured with process.cpuUsage().

Work in that file or add helpers beside it. Use Node 24 TypeScript with type stripping, no dependencies, worker threads or WebAssembly. Run npm test for examples. There are hidden tests.
