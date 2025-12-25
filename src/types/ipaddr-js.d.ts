declare module 'ipaddr.js' {
  export type IPv4Kind = 'ipv4';
  export type IPv6Kind = 'ipv6';

  export interface IPAddr {
    kind(): IPv4Kind | IPv6Kind;
    toByteArray(): number[];
    toString(): string;
  }

  export function isValid(ip: string): boolean;
  export function parse(ip: string): IPAddr;
}
