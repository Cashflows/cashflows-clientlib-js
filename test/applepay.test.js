require('./mocha.setup.js');

const assert = require('assert');
const jsdom = require('jsdom-global');
const Cashflows = require('../dist/cashflows-clientlib.js').Cashflows;

const SDK_URL = 'https://applepay.cdn-apple.com/jsapi/1.latest/apple-pay-sdk.js';

function defineApplePaySession(sessions, capabilities) {
	window.ApplePaySession = global.ApplePaySession = class {
		constructor() { sessions.push(this); }
		begin() {}
		completeMerchantValidation(data) { this.merchantValidation = data; }
		static applePayCapabilities() {
			return capabilities instanceof Error
				? Promise.reject(capabilities)
				: Promise.resolve({ paymentCredentialStatus: capabilities });
		}
	};
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Apple's SDK defines this element; the tests never load the real SDK.
const defineAppleButtonElement = () => window.customElements.define('apple-pay-button', class extends window.HTMLElement {});

describe('ApplePay', function() {
	// The first jsdom initialisation can be slow on a cold start.
	this.timeout(60000);

	let sessions;
	let logs;

	// Initialises ApplePay and starts the checkout, which runs the intent step that offers ApplePay.
	const start = (cashflows, buttonOptions) => {
		return cashflows.initApplePay('#apple-pay', buttonOptions).then(() => {
			cashflows.checkout().catch(() => {});
			return wait(100);
		});
	};

	beforeEach(function() {
		sessions = [];
		logs = [];
		jsdom('<!DOCTYPE html><html><head></head><body><button id="apple-pay" hidden></button></body></html>');
		this.log = console.log;
		console.log = message => logs.push(message);
	});

	afterEach(function() {
		console.log = this.log;
		delete global.ApplePaySession;
	});

	it('offers ApplePay without loading the SDK when ApplePaySession is available natively', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');

		return start(new Cashflows('valid-token-mock', true))
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
				assert.equal(document.querySelectorAll('script').length, 0, 'should not load the SDK when ApplePaySession exists');
				assert.equal(document.querySelectorAll('apple-pay-button').length, 0, 'should not render a button without buttonOptions');
			});
	});

	it('renders the Apple button with the given options and starts a session when it is clicked', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let cashflows = new Cashflows('valid-token-mock', true);

		let started = start(cashflows, { buttonStyle: 'white-outline', type: 'buy', locale: 'nl-NL' });
		return wait(50)
			.then(() => {
				let script = document.querySelector('script');
				assert.ok(script, 'should load the SDK also when ApplePaySession exists');
				assert.equal(script.getAttribute('src'), SDK_URL, 'should load the Apple SDK');
				defineAppleButtonElement();
				script.dispatchEvent(new window.Event('load'));
				return started;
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

	it('renders a fallback button when the Apple button element is unavailable', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let started = start(new Cashflows('valid-token-mock', true), {});

		return wait(50)
			.then(() => {
				document.querySelector('script').dispatchEvent(new window.Event('load'));
				return started;
			})
			.then(() => {
				assert.equal(document.querySelectorAll('#apple-pay apple-pay-button').length, 0);
				assert.equal(document.querySelectorAll('#apple-pay .cfbc-apple-pay-fallback').length, 1, 'should render the fallback button');
			});
	});

	it('uses default button options', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let started = start(new Cashflows('valid-token-mock', true), {});

		return wait(50)
			.then(() => {
				defineAppleButtonElement();
				document.querySelector('script').dispatchEvent(new window.Event('load'));
				return started;
			})
			.then(() => {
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

	it('re-enables the target and notifies the host after a merchant validation failure without rejecting the checkout', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		let cashflows = new Cashflows('valid-token-mock', true);
		let settled = false;
		let errors = [];
		window.addEventListener('cfbc:apple-pay-error', event => errors.push(event.detail.message));

		return cashflows.initApplePay('#apple-pay')
			.then(() => {
				cashflows.checkout().then(() => settled = true, () => settled = true);
				return wait(100);
			})
			.then(() => {
				let target = document.querySelector('#apple-pay');
				target.click();
				sessions[0].onvalidatemerchant({ validationURL: 'https://apple-pay-gateway.apple.com/validate' });
				return wait(100).then(() => {
					assert.ok(!target.hasAttribute('disabled'), 'should re-enable the target so the customer can retry');
					assert.deepEqual(sessions[0].merchantValidation, {}, 'should complete the merchant validation with an empty object');
					assert.equal(errors.length, 1, 'should notify the host');
					assert.ok(!settled, 'should keep the checkout pending so a retry can succeed');
				});
			});
	});

	it('notifies the host when the session cannot be created', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		window.ApplePaySession = global.ApplePaySession = class { constructor() { throw new Error('boom'); } };
		let cashflows = new Cashflows('valid-token-mock', true);
		let errors = [];
		window.addEventListener('cfbc:apple-pay-error', event => errors.push(event.detail.message));

		return cashflows.initApplePay('#apple-pay')
			.then(() => {
				cashflows.checkout().catch(() => {});
				return wait(100);
			})
			.then(() => {
				let target = document.querySelector('#apple-pay');
				target.click();
				assert.ok(!target.hasAttribute('disabled'), 'should re-enable the target');
				assert.deepEqual(errors, ['ApplePay session could not be created: boom']);
			});
	});

	it('does not load the SDK when it is already ready', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		defineAppleButtonElement();

		return start(new Cashflows('valid-token-mock', true), {})
			.then(() => {
				assert.equal(document.querySelectorAll('script').length, 0, 'should not inject the SDK again');
				assert.equal(document.querySelectorAll('#apple-pay apple-pay-button').length, 1);
			});
	});

	it('still offers ApplePay when applePayCapabilities is missing', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');
		delete window.ApplePaySession.applePayCapabilities;

		return start(new Cashflows('valid-token-mock', true))
			.then(() => assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button'));
	});

	it('loads the Apple SDK when ApplePaySession is missing and offers ApplePay for unknown credential status', function() {
		let started = start(new Cashflows('valid-token-mock', true));

		return wait(50)
			.then(() => {
				let script = document.querySelector('script');
				assert.ok(script, 'should add the SDK script');
				assert.equal(script.getAttribute('src'), SDK_URL, 'should load the Apple SDK');

				// Simulate the SDK defining ApplePaySession once it has loaded.
				defineApplePaySession(sessions, 'paymentCredentialStatusUnknown');
				script.dispatchEvent(new window.Event('load'));
				return started;
			})
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
			});
	});

	it('offers ApplePay when the status is paymentCredentialsUnavailable', function() {
		defineApplePaySession(sessions, 'paymentCredentialsUnavailable');

		return start(new Cashflows('valid-token-mock', true))
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
			});
	});

	it('still offers ApplePay and logs when it is reported as unsupported', function() {
		defineApplePaySession(sessions, 'applePayUnsupported');

		return start(new Cashflows('valid-token-mock', true))
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
				assert.ok(logs.includes('Apple Pay is reported as unsupported on this device or merchant; offering it anyway.'), 'should log the unsupported case');
			});
	});

	it('still offers ApplePay and logs when the Apple SDK fails to load', function() {
		let started = start(new Cashflows('valid-token-mock', true));

		return wait(50)
			.then(() => {
				document.querySelector('script').dispatchEvent(new window.Event('error'));
				return started;
			})
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
				assert.ok(logs.includes('Apple Pay SDK could not be loaded.'), 'should log the load failure');
				assert.ok(logs.includes('Apple Pay SDK loaded, but ApplePaySession is unavailable in this browser.'), 'should log the missing session');
			});
	});

	it('still offers ApplePay and logs when the capability check rejects', function() {
		defineApplePaySession(sessions, new Error('capabilities failed'));

		return start(new Cashflows('valid-token-mock', true))
			.then(() => {
				assert.ok(!document.querySelector('#apple-pay').hasAttribute('hidden'), 'should show the button');
				assert.ok(logs.includes('Apple Pay capability check failed: capabilities failed'), 'should log the failure');
			});
	});

	it('logs when get-payment-request fails', function() {
		defineApplePaySession(sessions, 'paymentCredentialsAvailable');

		return start(new Cashflows('apple-request-failure-token', true))
			.then(() => {
				assert.ok(document.querySelector('#apple-pay').hasAttribute('hidden'), 'should keep the button hidden');
				assert.ok(logs.some(message => message.startsWith('Apple Pay could not be initialized: ')), 'should log the failure');
			});
	});
});
