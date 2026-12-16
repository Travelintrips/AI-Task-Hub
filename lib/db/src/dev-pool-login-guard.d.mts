export declare function devPoolLoginOptions<T extends new (...args: never[]) => unknown>(
  Client: T,
  connectionString: string,
  env: NodeJS.ProcessEnv,
  now?: () => number,
): { Client?: T };
