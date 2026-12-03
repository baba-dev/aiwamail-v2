import { connect } from "cloudflare:sockets";
import PostalMime from "postal-mime";
import { makeHandler } from "./http.mjs";
export default {fetch:makeHandler(connect,(bytes,options)=>PostalMime.parse(bytes,options))};
