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
	// The first jsdom initialisation can be slow on a cold start.
	this.timeout(60000);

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
				assert.equal(document.querySelectorAll('apple-pay-button').length, 0, 'should not render a button without buttonOptions');
			});
	});

	it('renders the Apple button with the given options and starts a session when it is clicked', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let cashflows = new Cashflows('valid-token-mock', true);

		let initialised = cashflows.initApplePay('#apple-pay', { buttonStyle: 'white-outline', type: 'buy', locale: 'nl-NL' });
		let script = document.querySelector('script');
		assert.ok(script, 'should load the SDK also when ApplePaySession exists');
		assert.equal(script.getAttribute('src'), SDK_URL, 'should load the Apple SDK');
		script.dispatchEvent(new window.Event('load'));

		return initialised
			.then(() => {
				cashflows.checkout();
				return wait(100);
			})
			.then(() => {
				let target = document.querySelector('#apple-pay');
				let button = target.querySelector('apple-pay-button');
				assert.ok(button, 'should render the button inside the target');
				assert.equal(button.getAttribute('buttonstyle'), 'white-outline');
				assert.equal(button.getAttribute('type'), 'buy');
				assert.equal(button.getAttribute('locale'), 'nl-NL');
				assert.ok(!target.hasAttribute('hidden'), 'should show the target');

				button.click();
				assert.equal(sessions.length, 1, 'should start a session when the rendered button is clicked');
				assert.ok(target.hasAttribute('disabled'), 'should disable the target while the session is active');

				button.click();
				assert.equal(sessions.length, 1, 'should not start a second session while one is active');
			});
	});

	it('uses default button options', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let cashflows = new Cashflows('valid-token-mock', true);

		let initialised = cashflows.initApplePay('#apple-pay', {});
		document.querySelector('script').dispatchEvent(new window.Event('load'));

		return initialised.then(() => {
			let button = document.querySelector('#apple-pay apple-pay-button');
			assert.equal(button.getAttribute('buttonstyle'), 'black');
			assert.equal(button.getAttribute('type'), 'plain');
			assert.ok(!button.hasAttribute('locale'), 'should not set a locale by default');
		});
	});

	it('re-enables the target and dispatches an event when the sheet is cancelled', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let cashflows = new Cashflows('valid-token-mock', true);
		let events = 0;
		let settled = false;
		window.addEventListener('cfbc:apple-pay-cancelled', () => events++);

		return cashflows.initApplePay('#apple-pay')
			.then(() => {
				cashflows.checkout().then(() => settled = true, () => settled = true);
				return wait(100);
			})
			.then(() => {
				let target = document.querySelector('#apple-pay');
				target.click();
				assert.ok(target.hasAttribute('disabled'), 'should disable the target on click');

				sessions[0].oncancel();
				assert.ok(!target.hasAttribute('disabled'), 'should re-enable the target');
				assert.equal(events, 1, 'should dispatch the cancelled event once');
				return wait(50);
			})
			.then(() => assert.ok(!settled, 'should not settle the checkout promise'));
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
