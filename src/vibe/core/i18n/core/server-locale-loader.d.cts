declare function serverLocaleLoader(source: string): string;

declare namespace serverLocaleLoader {
  function localeDomainOf(resourcePath: string): string;
  function transformServerLocaleSource(
    source: string,
    resourcePath?: string,
  ): string;
}

export = serverLocaleLoader;
