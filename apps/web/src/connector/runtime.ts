import 'server-only';
import { ConnectorAuthRepository, prisma } from '@emgloop/database';
export const connectorAuth = new ConnectorAuthRepository(prisma);
