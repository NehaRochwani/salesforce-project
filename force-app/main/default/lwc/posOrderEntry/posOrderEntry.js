import { LightningElement, wire, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { refreshApex } from '@salesforce/apex';
import getActiveRestaurants from '@salesforce/apex/POSController.getActiveRestaurants';
import getMenuCategories from '@salesforce/apex/POSController.getMenuCategories';
import getMenuItems from '@salesforce/apex/POSController.getMenuItems';
import getAvailableTables from '@salesforce/apex/POSController.getAvailableTables';
import createOrder from '@salesforce/apex/POSController.createOrder';

export default class PosOrderEntry extends LightningElement {
    // Context State Variables
    @track restaurantId;
    @track orderType = 'Dine-In';
    @track tableId;
    @track customerName = '';
    @track customerPhone = '';
    @track deliveryAddress = '';
    @track paymentMethod = 'Cash';
    @track selectedCategory = 'All';

    // Master Collection State
    @track restaurantOptions = [];
    @track tableOptions = [];
    @track categories = [];
    @track menuItems = [];
    @track filteredMenu = [];
    @track cart = [];

    // Summary Aggregates
    subtotal = 0;
    gst = 0;
    grandTotal = 0;

    // Static Picklist Configuration
    orderTypeOptions = [
        { label: 'Dine-In', value: 'Dine-In' },
        { label: 'Takeaway', value: 'Takeaway' },
        { label: 'Delivery', value: 'Delivery' }
    ];

    paymentOptions = [
        { label: 'Cash', value: 'Cash' },
        { label: 'Card', value: 'Card' },
        { label: 'UPI', value: 'UPI' },
        { label: 'Wallet', value: 'Wallet' }
    ];

    // Wire Response Trackers for Manual Refreshing
    wiredTablesResult;
    wiredCategoriesResult;
    wiredMenuResult;

    // Wire: Fetching active restaurants
    @wire(getActiveRestaurants)
    wiredRestaurants({ error, data }) {
        if (data) {
            this.restaurantOptions = data.map(res => ({
                label: res.Name,
                value: res.Id
            }));
        } else if (error) {
            this.showToast('Error', 'Failed to load outlets.', 'error');
        }
    }

    // Wire: Fetching active tables per outlet
    @wire(getAvailableTables, { restaurantId: '$restaurantId' })
    wiredTables(result) {
        this.wiredTablesResult = result;
        if (result.data) {
            this.tableOptions = result.data.map(tbl => ({
                label: `Table ${tbl.Table_Number__c} (${tbl.Seating_Capacity__c} Pax)`,
                value: tbl.Id
            }));
        } else {
            this.tableOptions = [];
        }
    }

    // Wire: Fetching categories per outlet
    @wire(getMenuCategories, { restaurantId: '$restaurantId' })
    wiredCategories(result) {
        this.wiredCategoriesResult = result;
        if (result.data) {
            this.categories = result.data;
        } else {
            this.categories = [];
        }
    }

    // Wire: Fetching menu items per outlet
    @wire(getMenuItems, { restaurantId: '$restaurantId' })
    wiredMenu(result) {
        this.wiredMenuResult = result;
        if (result.data) {
            this.menuItems = result.data;
            this.filterMenuByCategories(); // Auto run filter on query return
        } else {
            this.menuItems = [];
            this.filteredMenu = [];
        }
    }

    // Conditional UI Property Enablers
    get isDineIn() { return this.orderType === 'Dine-In'; }
    get isTakeaway() { return this.orderType === 'Takeaway'; }
    get isDelivery() { return this.orderType === 'Delivery'; }

    // Header Handle Conversions
    handleRestaurant(event) {
        this.restaurantId = event.detail.value;
        this.cart = [];
        this.tableId = null;
        this.selectedCategory = 'All'; // Default back to All
        this.calculateTotals();
    }

    handleOrderType(event) {
        this.orderType = event.detail.value;
        this.tableId = null;
    }

    // Fixed Selection capturing using event.detail.value
    handleCategorySelect(event) {
        this.selectedCategory = event.detail.value;
        this.filterMenuByCategories();
    }

    // Robust structural filtering layout logic
    filterMenuByCategories() {
        if (!this.menuItems || this.menuItems.length === 0) {
            this.filteredMenu = [];
            return;
        }

        if (this.selectedCategory === 'All') {
            this.filteredMenu = [...this.menuItems];
        } else {
            this.filteredMenu = this.menuItems.filter(
                item => item.Menu_Category__c === this.selectedCategory
            );
        }
    }

    // Customer & Field Parameter Capturing
    handleTable(event) { this.tableId = event.detail.value; }
    handleCustomerName(event) { this.customerName = event.detail.value; }
    handleCustomerPhone(event) { this.customerPhone = event.detail.value; }
    handleDeliveryAddress(event) { this.deliveryAddress = event.detail.value; }
    handlePayment(event) { this.paymentMethod = event.detail.value; }

    // Live Cart Core Functionalities
    addToCart(event) {
        const itemId = event.target.dataset.id;
        const menuItem = this.menuItems.find(item => item.Id === itemId);
        const existingLine = this.cart.find(line => line.Id === itemId);

        if (existingLine) {
            existingLine.quantity += 1;
            existingLine.total = existingLine.quantity * existingLine.Price__c;
        } else {
            this.cart.push({
                Id: menuItem.Id,
                Name: menuItem.Name,
                Price__c: menuItem.Price__c,
                quantity: 1,
                total: menuItem.Price__c
            });
        }
        this.cart = [...this.cart];
        this.calculateTotals();
    }

    increaseQty(event) {
        const itemId = event.target.dataset.id;
        const item = this.cart.find(line => line.Id === itemId);
        if (item) {
            item.quantity += 1;
            item.total = item.quantity * item.Price__c;
            this.cart = [...this.cart];
            this.calculateTotals();
        }
    }

    decreaseQty(event) {
        const itemId = event.target.dataset.id;
        const item = this.cart.find(line => line.Id === itemId);
        if (item) {
            if (item.quantity > 1) {
                item.quantity -= 1;
                item.total = item.quantity * item.Price__c;
            } else {
                this.cart = this.cart.filter(line => line.Id !== itemId);
            }
            this.cart = [...this.cart];
            this.calculateTotals();
        }
    }

    removeItem(event) {
        const itemId = event.target.dataset.id;
        this.cart = this.cart.filter(line => line.Id !== itemId);
        this.calculateTotals();
    }

    calculateTotals() {
        this.subtotal = this.cart.reduce((sum, line) => sum + line.total, 0);
        this.gst = Math.round((this.subtotal * 0.05) * 100) / 100;
        this.grandTotal = this.subtotal + this.gst;
    }

    // Place Order Execution & Validation Flow
    async placeOrder() {
        if (!this.restaurantId) {
            this.showToast('Validation Error', 'Please choose a restaurant outlet.', 'error');
            return;
        }
        if (this.cart.length === 0) {
            this.showToast('Validation Error', 'Your cart is completely empty.', 'error');
            return;
        }
        if (this.isDineIn && !this.tableId) {
            this.showToast('Validation Error', 'Dine-In orders require table assignments.', 'error');
            return;
        }
        if (this.isDelivery && !this.deliveryAddress) {
            this.showToast('Validation Error', 'Delivery orders require a destination address.', 'error');
            return;
        }

        const wrapperItems = this.cart.map(item => ({
            menuItemId: item.Id,
            quantity: item.quantity,
            unitPrice: item.Price__c
        }));

        try {
            await createOrder({
                restaurantId: this.restaurantId,
                orderType: this.orderType,
                tableId: this.tableId,
                customerName: this.customerName,
                customerPhone: this.customerPhone,
                deliveryAddress: this.deliveryAddress,
                cartItems: wrapperItems,
                paymentMethod: this.paymentMethod
            });

            this.showToast('Success', 'Order was processed successfully!', 'success');
            this.resetForm();
            
            // Re-fetch data values automatically
            await Promise.all([
                refreshApex(this.wiredTablesResult),
                refreshApex(this.wiredMenuResult),
                refreshApex(this.wiredCategoriesResult)
            ]);

        } catch (error) {
            this.showToast('Transaction Failed', error.body?.message || 'An processing error occurred.', 'error');
        }
    }

    resetForm() {
        this.cart = [];
        this.tableId = null;
        this.customerName = '';
        this.customerPhone = '';
        this.deliveryAddress = '';
        this.selectedCategory = 'All';
        this.calculateTotals();
    }

    showToast(title, message, variant) {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}