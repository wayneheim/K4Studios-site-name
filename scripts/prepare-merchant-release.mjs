import {prepareMerchantReleaseInputs} from './lib/merchant-release-inputs.mjs';
prepareMerchantReleaseInputs({mode:process.env.K4_MERCHANT_ARCHITECTURE||'shared',refreshCommercialData:process.env.K4_MERCHANT_RECOVERY==='1'});
