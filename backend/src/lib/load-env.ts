import { config } from 'dotenv';
// Entry points load configuration before importing the driver-backed client.
if(process.env.NODE_ENV!=='test')config({quiet:true});
