// A Next.js 16.5 app with Go Route Handlers (experimental.goRoutes). next dev
// and next build add the nextjs.org/go requirement and a directory
// replacement to the SDK inside the installed next package; ./next/go stands
// in for ./node_modules/next/go, which git ignores.
module example.com/nextapp

go 1.27.0

require nextjs.org/go v0.0.0

replace nextjs.org/go => ./next/go
