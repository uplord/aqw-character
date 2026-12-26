import key from '../generated-key.mjs';
import {handle} from '../api.mjs';
export default request=>handle(request,key,'profile');
export const config={path:'/api/v3/character',rateLimit:{windowLimit:20,windowSize:60,aggregateBy:['ip','domain']}};
