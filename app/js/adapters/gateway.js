export class GatewayError extends Error {}
export const gatewayConfigured=()=>false;
export async function callGateway(){throw new GatewayError('公開体験版では外部サービスに接続しません。');}
export const gatewayHealth=callGateway;
