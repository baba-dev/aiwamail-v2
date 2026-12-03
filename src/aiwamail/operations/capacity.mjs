// Consume measured aggregates, never email content. Missing samples fail closed.
const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
export function assessCapacity(sample,budget){
 const failures=[];
 for(const key of ['users','domains','requestsPerUserDay','cpuP99Ms','subrequestsP99','subrequestsMax','d1ReadRowsPerRequest','d1WriteRowsPerRequest','miabConnectionsPeak','groqRequestsDay','groqTokensDay'])if(!positive(sample?.[key]))failures.push('missing:'+key);
 for(const key of ['requestsDay','cpuMs','subrequests','d1ReadRowsDay','d1WriteRowsDay','miabConnections','groqRequestsDay','groqTokensDay'])if(!positive(budget?.[key]))failures.push('budget:'+key);
 if(failures.length)return {ready:false,failures};
 if(sample.subrequestsMax<sample.subrequestsP99)failures.push('invalid_subrequest_sample');
 if(sample.users<100||sample.domains<15)failures.push('unrepresentative_population');
 const requests=sample.users*sample.requestsPerUserDay;
 const projected={requestsDay:requests,cpuMs:sample.cpuP99Ms,subrequests:sample.subrequestsMax,d1ReadRowsDay:requests*sample.d1ReadRowsPerRequest,d1WriteRowsDay:requests*sample.d1WriteRowsPerRequest,miabConnections:sample.miabConnectionsPeak,groqRequestsDay:sample.groqRequestsDay,groqTokensDay:sample.groqTokensDay};
 const utilization=Object.fromEntries(Object.entries(projected).map(([key,value])=>[key,value/budget[key]]));
 for(const [key,ratio] of Object.entries(utilization))if(ratio>0.8)failures.push('headroom:'+key);
 return {ready:!failures.length,failures,projected,utilization,headroomRequired:0.2};
}
