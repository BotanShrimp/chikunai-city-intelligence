declare namespace Cloudflare {
  interface Env {
    LOCAL_PREVIEW?: string;
    ASSETS: Fetcher;
  }
}
type Env = Cloudflare.Env;
