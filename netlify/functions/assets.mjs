import key from '../generated-key.mjs';
import {handle} from '../api.mjs';
export default request=>handle(request,key,'assets');
export const config={path:['/api/asset','/api/background'],rateLimit:{windowLimit:240,windowSize:60,aggregateBy:['ip','domain']}};
