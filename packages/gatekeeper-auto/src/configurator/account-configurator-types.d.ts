/** The values of the account configurator. Connecting the account grants the whole account: nothing to choose. */
export type AutoAccountConfiguratorValues = {
  /** A placeholder field that gives `isReady` something to check. */
  confirmed?: string | null;
};

/** The configurator frame's capability: the resource URL the connection is recorded under. */
export interface AutoAccountConfiguratorRpc {
  /** The Auto cloud's address, which is the one resource the whole account is. */
  resourceUrl(): Promise<string>;
}
