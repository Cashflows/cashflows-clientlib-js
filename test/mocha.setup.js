const axios = require('axios');
const MockAdapter = require("axios-mock-adapter");

before(function() {
    this.mock = new MockAdapter(axios);
    this.mock
        .onGet("api/gateway/payment-intents/valid-token-mock").reply(200, {
            data: { token: 'valid-token-mock', 'paymentStatus': 'Pending' }
        })
        .onGet("api/gateway/payment-intents/invalid-token-mock").reply(404)
		.onPost("payment/apple-pay/get-payment-request?token=valid-token-mock").reply(200, { partnerMerchantIdentifier: 'merchant.mock' })
		.onPost("payment/apple-pay/validate-merchant?token=valid-token-mock").reply(500)
		.onGet("api/gateway/payment-intents/apple-request-failure-token").reply(200, { data: { token: 'apple-request-failure-token', 'paymentStatus': 'Pending' } })
		.onPost("payment/apple-pay/get-payment-request?token=apple-request-failure-token").reply(500)
		.onPost("api/gateway/payment-intents/valid-token-mock/payments").reply(config => {
			return [ 200, { data: { paymentStatus: 'Paid', requestData: JSON.parse(config.data) } } ];
		})
		.onGet("api/gateway/payment-intents/valid-token-mock/stored-cards").reply(config => {
			return [ 200, { data: [ { maskedCardNumber: '**** **** **** 1234', cardExpiryMonth: 1, cardExpiryYear: 23, encryptedCardData: 'AAAA' } ] } ];
		})
        .onAny().reply(404);
});

after(function() {
    this.mock.restore();
});
