require('./mocha.setup.js');

const assert = require('assert');
const jsdom = require('jsdom-global');
const Cashflows = require('../dist/cashflows-clientlib.js').Cashflows;

const SDK_URL = 'https://applepay.cdn-apple.com/jsapi/1.latest/apple-pay-sdk.js';

function defineApplePaySession(sessions, capabilityStatus) {
	window.ApplePaySession = global.ApplePaySession = class {
		constructor() { sessions.push(this); }
		begin() {}
		static applePayCapabilities() { return Promise.resolve({ paymentCredentialStatus: capabilityStatus }); }
	};
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

describe('ApplePay', function() {
	let sessions;

	beforeEach(function() {
		sessions = [];
		jsdom('<!DOCTYPE html><html><head></head><body><button id="apple-pay" hidden></button></body></html>');
	});

	afterEach(function() {
		delete global.ApplePaySession;
	});

	it('offers ApplePay without loading the SDK when ApplePaySession is available natively', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let cashflows = new Cashflows('valid-token-mock', true);

		return cashflows.initApplePay('#apple-pay')
			.then(() => {
				cashflows.checkout();
				return wait(100);
			})
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
				assert.equal(document.querySelectorAll('script').length, 0, 'should not load the SDK when ApplePaySession exists');
			});
	});

	it('loads the Apple SDK when ApplePaySession is missing and offers ApplePay for unknown credential status', function() {
		let cashflows = new Cashflows('valid-token-mock', true);

		let initialised = cashflows.initApplePay('#apple-pay');
		let script = document.querySelector('script');
		assert.ok(script, 'should add the SDK script');
		assert.equal(script.getAttribute('src'), SDK_URL, 'should load the Apple SDK');

		// Simulate the SDK defining ApplePaySession once it has loaded.
		defineApplePaySession(sessions, 'paymentCredentialStatusUnknown');
		script.dispatchEvent(new window.Event('load'));

		return initialised
			.then(() => {
				cashflows.checkout();
				return wait(100);
			})
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
			});
	});

	it('keeps the button hidden when ApplePay is unsupported', function() {
		defineApplePaySession(sessions, 'applePayUnsupported');
		let cashflows = new Cashflows('valid-token-mock', true);

		return cashflows.initApplePay('#apple-pay')
			.then(() => {
				cashflows.checkout();
				return wait(100);
			})
			.then(() => {
				assert.ok(document.querySelector('#apple-pay').hasAttribute('hidden'), 'should keep the button hidden');
			});
	});

	it('resolves silently when the Apple SDK fails to load', function() {
		let cashflows = new Cashflows('valid-token-mock', true);

		let initialised = cashflows.initApplePay('#apple-pay');
		document.querySelector('script').dispatchEvent(new window.Event('error'));

		return initialised.then(() => {
			assert.ok(document.querySelector('#apple-pay').hasAttribute('hidden'), 'should keep the button hidden');
		});
	});
});
