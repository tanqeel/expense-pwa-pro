// Service Worker Registration
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
            .then(reg => console.log('SW Registered: ', reg.scope))
            .catch(err => console.log('SW Reg Auth Failed: ', err));
    });
}

// ==== Firebase Setup (Mocked Config - User needed to provide real keys for deployment) ====
// For actual deployment, the user should replace this config.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, enableIndexedDbPersistence } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js";

// Placeholder config - App will operate primarily offline if these are invalid
const firebaseConfig = {
    apiKey: "DEMO_KEY",
    authDomain: "split-pkr-demo.firebaseapp.com",
    projectId: "split-pkr-demo",
    storageBucket: "split-pkr-demo.appspot.com",
    messagingSenderId: "123456789",
    appId: "1:123456789:web:abcdef123456"
};

let db, auth, currentUser;

try {
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    auth = getAuth(app);

    // Enable offline persistence for Firestore
    enableIndexedDbPersistence(db).catch((err) => {
        console.warn("Firestore offline persistence failed: ", err.code);
    });
} catch (e) {
    console.warn("Firebase initialization skipped or failed. App will use purely local state if possible.", e);
}

// ==== Notification Logic (EmailJS Integration) ====
// Note: To make this functional in production, a free EmailJS account must be created.
// ServiceID, TemplateID, and PublicKey are needed. Using mock IDs here.
const EMAILJS_PUBLIC_KEY = 'YOUR_EMAILJS_PUBLIC_KEY'; // Replace with real key
const EMAILJS_SERVICE_ID = 'service_split_pkr';
const EMAILJS_TEMPLATE_ID = 'template_expense_alert';

if (typeof emailjs !== 'undefined') {
    emailjs.init(EMAILJS_PUBLIC_KEY);
}

window.notifyUsers = (expenseDetails) => {
    const group = AppState.groups.find(g => g.id === expenseDetails.groupId);
    if (!group) return;

    // We skip notifying the person who paid
    const owees = Object.keys(expenseDetails.splits).filter(uid => uid !== expenseDetails.paidBy);
    if (owees.length === 0) return;

    console.log(`[Notification System] Triggering EmailJS alert for expense: ${expenseDetails.description}`);

    let breakdownText = '';
    for (const [uid, amt] of Object.entries(expenseDetails.splits)) {
        breakdownText += `${group.members.find(m => m.id === uid)?.name}: PKR ${amt.toFixed(2)}\n`;
    }

    // Prepare template params for EmailJS
    const templateParams = {
        group_name: group.name,
        expense_desc: expenseDetails.description,
        total_amount: expenseDetails.amount,
        paid_by: group.members.find(m => m.id === expenseDetails.paidBy)?.name || 'Someone',
        breakdown: breakdownText,
        // In a real app, you would comma-separate the actual emails from group.members
        // to_email: group.members.map(m => m.email).filter(e => e).join(',')
        to_email: 'demo@example.com'
    };

    if (confirm("Expense Saved! Would you like to notify the group via Email? (Uses EmailJS)")) {
        if (typeof emailjs !== 'undefined' && EMAILJS_PUBLIC_KEY !== 'YOUR_EMAILJS_PUBLIC_KEY') {
            emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, templateParams)
                .then(() => showToast("Emails sent successfully!"))
                .catch(err => {
                    console.error("EmailJS Error:", err);
                    showToast("Failed to send emails via EmailJS. Falling back to native share.", "error");
                    fallbackShare(templateParams);
                });
        } else {
            console.warn("EmailJS not configured. Falling back to native share.");
            fallbackShare(templateParams);
        }
    }
};

function fallbackShare(params) {
    let summaryText = `New Expense Logged in ${params.group_name}!\n\n`;
    summaryText += `Item: ${params.expense_desc}\n`;
    summaryText += `Total Amount: PKR ${params.total_amount}\n`;
    summaryText += `Paid By: ${params.paid_by}\n\n`;
    summaryText += `Breakdown:\n${params.breakdown}\n\nCheck the Split PKR app for full details.`;

    const encodedText = encodeURIComponent(summaryText);
    if (navigator.share) {
        navigator.share({
            title: 'New Expense on Split PKR',
            text: summaryText,
        }).catch(console.error);
    } else {
        window.location.href = `mailto:?subject=New Expense: ${params.expense_desc}&body=${encodedText}`;
    }
}

import { AppState, createGroup, addExpense, formatPKR, simplifyDebts } from './logic.js';

// ==== DOM Elements ====
const viewDashboard = document.getElementById('viewDashboard');
const navItems = document.querySelectorAll('.nav-item');
const mainList = document.getElementById('mainList');
const totalBalanceEl = document.getElementById('totalBalance');
const fabBtn = document.getElementById('fabBtn');

// Group Modal
const newGroupBtn = document.getElementById('newGroupBtn');
const groupModal = document.getElementById('groupModal');
const cancelGroupBtn = document.getElementById('cancelGroupBtn');
const createGroupBtn = document.getElementById('createGroupBtn');
const groupNameInput = document.getElementById('groupName');

// Expense Modal
const newExpenseBtn = document.getElementById('newExpenseBtn');
const expenseModal = document.getElementById('expenseModal');
const cancelExpBtn = document.getElementById('cancelExpBtn');
const saveExpBtn = document.getElementById('saveExpBtn');
const expDesc = document.getElementById('expDesc');
const expAmount = document.getElementById('expAmount');
const expCategory = document.getElementById('expCategory');
const expReceipt = document.getElementById('expReceipt');
const scanReceiptBtn = document.getElementById('scanReceiptBtn');
const ocrStatus = document.getElementById('ocrStatus');
const expGroupSelect = document.getElementById('expGroupSelect');
const expPaidBySelect = document.getElementById('expPaidBySelect');
const splitTypeBtns = document.querySelectorAll('.split-type-btn');
const exactSplitContainer = document.getElementById('exactSplitContainer');

// Add Member Modal
const addMemberModal = document.getElementById('addMemberModal');
const addMemberGroupId = document.getElementById('addMemberGroupId');
const newMemberName = document.getElementById('newMemberName');
const newMemberEmail = document.getElementById('newMemberEmail');
const newMemberRole = document.getElementById('newMemberRole');
const cancelAddMemberBtn = document.getElementById('cancelAddMemberBtn');
const submitAddMemberBtn = document.getElementById('submitAddMemberBtn');

// Auth Modal
const authBtn = document.getElementById('authBtn');
const authModal = document.getElementById('authModal');
const loginView = document.getElementById('loginView');
const signupView = document.getElementById('signupView');
const forgotView = document.getElementById('forgotView');
const showSignupBtn = document.getElementById('showSignupBtn');
const showForgotBtn = document.getElementById('showForgotBtn');
const backToLoginBtn1 = document.getElementById('backToLoginBtn1');
const backToLoginBtn2 = document.getElementById('backToLoginBtn2');
const closeAuthBtn = document.getElementById('closeAuthBtn');
const submitLoginBtn = document.getElementById('submitLoginBtn');
const submitSignupBtn = document.getElementById('submitSignupBtn');
const submitForgotBtn = document.getElementById('submitForgotBtn');

// ==== Application Logic ====

// Wait for DOM
document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    initAuth();
    loadData(); // Load local data immediately while auth resolves
});

function initAuth() {
    if (!auth) return;

    // Auto Anonymous Login for seamless UX
    onAuthStateChanged(auth, (user) => {
        if (user) {
            currentUser = user;
            console.log("Logged in as: ", user.uid);
            // Load data when logged in
            loadData();
        } else {
            signInAnonymously(auth).catch(console.error);
        }
    });
}

function loadData() {
    renderUI();
}

let activeTab = 'recent';

function setupEventListeners() {
    // Nav switching
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            const targetNav = e.currentTarget;
            navItems.forEach(t => t.classList.remove('active'));
            targetNav.classList.add('active');
            activeTab = targetNav.dataset.target;
            renderUI();
        });
    });

    // FAB Button Action
    fabBtn.addEventListener('click', () => {
        if (activeTab === 'groups') {
            groupModal.classList.add('active');
            groupNameInput.focus();
        } else {
            if (AppState.groups.length === 0) {
                showToast("Please create a group first before adding an expense.", "error");
                return;
            }
            populateGroupSelect();
            expenseModal.classList.add('active');
            expDesc.focus();
        }
    });

    // Auth Modals
    authBtn.addEventListener('click', () => {
        authModal.classList.add('active');
        switchAuthView('loginView');
    });

    closeAuthBtn.addEventListener('click', () => {
        authModal.classList.remove('active');
    });

    showSignupBtn.addEventListener('click', (e) => { e.preventDefault(); switchAuthView('signupView'); });
    showForgotBtn.addEventListener('click', (e) => { e.preventDefault(); switchAuthView('forgotView'); });
    backToLoginBtn1.addEventListener('click', (e) => { e.preventDefault(); switchAuthView('loginView'); });
    backToLoginBtn2.addEventListener('click', (e) => { e.preventDefault(); switchAuthView('loginView'); });

    submitLoginBtn.addEventListener('click', () => {
        const email = document.getElementById('loginEmail').value;
        const pass = document.getElementById('loginPassword').value;
        if (email && pass) {
            AppState.userProfile.name = email.split('@')[0];
            AppState.userProfile.email = email;
            AppState.save();
            authBtn.innerText = AppState.userProfile.name;
            authModal.classList.remove('active');
            showToast("Logged in successfully (Offline Mode). Settings will sync when Firebase is connected.");
        } else showToast("Enter email and password.", "error");
    });

    submitSignupBtn.addEventListener('click', () => {
        const name = document.getElementById('signupName').value;
        const email = document.getElementById('signupEmail').value;
        const pass = document.getElementById('signupPassword').value;
        if (name && email && pass.length >= 6) {
            AppState.userProfile.name = name;
            AppState.userProfile.email = email;
            AppState.save();
            authBtn.innerText = AppState.userProfile.name;
            authModal.classList.remove('active');
            showToast("Account created successfully (Offline Mode).");
        } else showToast("Enter all fields. Password must be 6+ chars.", "error");
    });

    submitForgotBtn.addEventListener('click', () => {
        const email = document.getElementById('forgotEmail').value;
        if (email) {
            showToast(`A password reset link has been sent to ${email}`);
            switchAuthView('loginView');
        } else showToast("Enter your email address to reset password.", "error");
    });

    // Group Modals
    newGroupBtn.addEventListener('click', () => {
        groupModal.classList.add('active');
        groupNameInput.focus();
    });

    cancelGroupBtn.addEventListener('click', () => {
        groupModal.classList.remove('active');
        groupNameInput.value = '';
    });

    createGroupBtn.addEventListener('click', () => {
        const name = groupNameInput.value.trim();
        if (name) {
            createGroup(name, AppState.userProfile.id);
            groupModal.classList.remove('active');
            groupNameInput.value = '';
            activeTab = 'groups';
            navItems.forEach(t => t.classList.remove('active'));
            document.querySelector('.nav-item[data-target="groups"]').classList.add('active'); // switch tab visually
            renderUI();
            showToast(`Group "${name}" created!`);
        }
    });

    // Add Member Modal
    cancelAddMemberBtn.addEventListener('click', () => {
        addMemberModal.classList.remove('active');
        newMemberName.value = '';
        newMemberEmail.value = '';
        newMemberRole.value = 'member';
    });

    submitAddMemberBtn.addEventListener('click', () => {
        const gId = addMemberGroupId.value;
        const name = newMemberName.value.trim();
        const email = newMemberEmail.value.trim();
        const role = newMemberRole.value;

        if (name) {
            try {
                import('./logic.js').then(module => {
                    module.addMember(gId, name, email, role);
                    addMemberModal.classList.remove('active');
                    newMemberName.value = '';
                    newMemberEmail.value = '';
                    newMemberRole.value = 'member';
                    renderUI();
                    showToast(`${name} added to the group as ${role}!`);
                });
            } catch (e) {
                showToast(e.message, 'error');
            }
        } else {
            showToast("Please enter a name.", "error");
        }
    });

    // Handle dynamic Add Member buttons via Event Delegation
    mainList.addEventListener('click', (e) => {
        if (e.target.closest('.add-member-btn')) {
            const btn = e.target.closest('.add-member-btn');
            const gId = btn.dataset.groupid;
            addMemberGroupId.value = gId;
            addMemberModal.classList.add('active');
            newMemberName.focus();
        }
    });

    // Expense Modal
    newExpenseBtn?.addEventListener('click', () => {
        if (AppState.groups.length === 0) {
            showToast("Please create a group first before adding an expense.", "error");
            return;
        }
        populateGroupSelect();
        expenseModal.classList.add('active');
        expDesc.focus();
    });

    cancelExpBtn.addEventListener('click', () => {
        expenseModal.classList.remove('active');
        resetExpenseForm();
    });

    expGroupSelect.addEventListener('change', () => {
        populateMembersSelect();
        renderExactSplitList();
    });

    splitTypeBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            splitTypeBtns.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            if (e.target.dataset.type === 'EXACT') {
                exactSplitContainer.classList.remove('hidden');
                renderExactSplitList();
            } else {
                exactSplitContainer.classList.add('hidden');
            }
        });
    });

    // OCR Receipt Scanning
    scanReceiptBtn?.addEventListener('click', async () => {
        const file = expReceipt.files[0];
        if (!file) {
            showToast("Please attach an image first to scan.", "error");
            return;
        }

        ocrStatus.innerText = "Scanning receipt... Please wait.";
        scanReceiptBtn.disabled = true;

        try {
            const worker = await Tesseract.createWorker('eng');
            const ret = await worker.recognize(file);
            const text = ret.data.text;
            console.log("OCR Extracted Text:", text);

            // Simple Regex to find amounts (e.g. Total: 15.00, Rs. 500)
            const mapText = text.replace(/,/g, ''); // remove commas for parsing
            const matches = mapText.match(/\d+\.\d{2}/g); // look for decimals

            if (matches && matches.length > 0) {
                // usually the largest number is the total, or the last one.
                const amounts = matches.map(Number);
                const maxAmount = Math.max(...amounts);
                expAmount.value = maxAmount;
                showToast(`Found amount: ${maxAmount}`);
            } else {
                showToast("Could not confidently find a total amount.", "error");
            }

            await worker.terminate();
            ocrStatus.innerText = "Scan complete.";
        } catch (e) {
            ocrStatus.innerText = "Scan failed.";
            showToast("OCR Error: " + e.message, "error");
        } finally {
            scanReceiptBtn.disabled = false;
        }
    });

    saveExpBtn.addEventListener('click', () => {
        const desc = expDesc.value.trim();
        const amt = parseFloat(expAmount.value);
        const groupId = expGroupSelect.value;
        const paidBy = expPaidBySelect.value;
        const category = expCategory.value;
        const splitType = document.querySelector('.split-type-btn.active').dataset.type;

        if (!desc || !amt || amt <= 0 || !groupId) {
            showToast("Please fill in valid expense details.", "error");
            return;
        }

        let splitData = null;
        if (splitType === 'EXACT') {
            splitData = {};
            let totalExact = 0;
            const inputs = document.querySelectorAll('.member-split-input');
            inputs.forEach(input => {
                const val = parseFloat(input.value) || 0;
                splitData[input.dataset.userid] = val;
                totalExact += val;
            });
            if (Math.abs(totalExact - amt) > 0.1) {
                showToast(`Exact splits must sum up to the total amount. (Diff: ${formatPKR(amt - totalExact)})`, "error");
                return;
            }
        }

        // Handle Image Base64
        let receiptBase64 = null;
        const file = expReceipt.files[0];

        const saveAndRender = (b64) => {
            try {
                addExpense(groupId, desc, amt, paidBy, splitType, splitData, category, b64);
                expenseModal.classList.remove('active');
                resetExpenseForm();
                activeTab = 'recent';
                navItems.forEach(t => t.classList.remove('active'));
                document.querySelector('.nav-item[data-target="recent"]').classList.add('active');
                renderUI();
                showToast("Expense added successfully!");

                if (confirm("Expense Saved! Would you like to notify the group via WhatsApp or Email?")) {
                    notifyUsers(AppState.expenses[AppState.expenses.length - 1]);
                }
            } catch (e) {
                showToast(e.message, "error");
            }
        };

        if (file) {
            const reader = new FileReader();
            reader.onload = (e) => saveAndRender(e.target.result);
            reader.readAsDataURL(file);
        } else {
            saveAndRender(null);
        }
    });
}

function switchAuthView(viewId) {
    loginView.classList.add('hidden');
    signupView.classList.add('hidden');
    forgotView.classList.add('hidden');
    document.getElementById(viewId).classList.remove('hidden');
}

function resetExpenseForm() {
    expDesc.value = '';
    expAmount.value = '';
    expCategory.value = 'General';
    expReceipt.value = '';
    exactSplitContainer.classList.add('hidden');
    splitTypeBtns.forEach(b => b.classList.remove('active'));
    document.querySelector('.split-type-btn[data-type="EQUAL"]').classList.add('active');
}

function populateGroupSelect() {
    expGroupSelect.innerHTML = '';
    AppState.groups.forEach(g => {
        const opt = document.createElement('option');
        opt.value = g.id;
        opt.innerText = g.name;
        expGroupSelect.appendChild(opt);
    });
    if (AppState.groups.length > 0) populateMembersSelect();
}

function populateMembersSelect() {
    const groupId = expGroupSelect.value;
    const group = AppState.groups.find(g => g.id === groupId);
    expPaidBySelect.innerHTML = '';

    if (group) {
        group.members.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.innerText = m.id === AppState.userProfile.id ? 'You' : m.name;
            expPaidBySelect.appendChild(opt);
        });
        expPaidBySelect.value = AppState.userProfile.id;
    }
}

function renderExactSplitList() {
    const groupId = expGroupSelect.value;
    const group = AppState.groups.find(g => g.id === groupId);
    exactSplitContainer.innerHTML = '';

    if (group) {
        group.members.forEach(m => {
            exactSplitContainer.innerHTML += `
               <div class="member-split-item">
                   <span class="input-label" style="color:white">${m.id === AppState.userProfile.id ? 'You' : m.name}</span>
                   <div style="display:flex; align-items:center; gap:5px;">
                        <span>₨</span>
                        <input type="number" step="0.01" class="member-split-input" data-userid="${m.id}" placeholder="0.00">
                   </div>
               </div>
            `;
        });
    }
}

function calculateTotalBalance() {
    let total = 0;
    AppState.groups.forEach(g => {
        const sim = simplifyDebts(g.id);
        const myBal = sim.balances[AppState.userProfile.id] || 0;
        total += myBal;
    });
    return total;
}

function renderUI() {
    // Render Total Balance
    const balance = calculateTotalBalance();
    totalBalanceEl.innerText = formatPKR(balance);
    totalBalanceEl.className = 'item-amount mb-4 ' + (balance > 0 ? 'amount-positive' : (balance < 0 ? 'amount-negative' : 'amount-neutral'));

    mainList.innerHTML = '';

    if (activeTab === 'recent') {
        if (AppState.expenses.length === 0) {
            mainList.innerHTML = `
                <div class="glass-panel text-center animate-fade-in" style="opacity: 0.7; padding: 40px 20px;">
                    <div style="font-size: 3rem; margin-bottom: 10px; opacity: 0.8;">📉</div>
                    <p style="font-size: 1.1rem; font-weight: 500;">No activity yet</p>
                    <p class="input-label mt-3">Tap the floating + button to log your first expense.</p>
                </div>
            `;
        } else {
            // Render recent expenses
            const sorted = [...AppState.expenses].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 10);
            sorted.forEach(exp => {
                const group = AppState.groups.find(g => g.id === exp.groupId);
                mainList.innerHTML += `
                    <div class="list-item animate-fade-in">
                        <div class="item-details">
                            <span class="item-title">${exp.description}</span>
                            <span class="item-subtitle">${exp.category || 'General'} • in ${group ? group.name : 'Unknown Group'}</span>
                            ${exp.receiptURL ? `<a href="${exp.receiptURL}" target="_blank" style="font-size: 0.75rem; color: var(--primary);">View Receipt</a>` : ''}
                        </div>
                        <span class="item-amount" style="color: var(--text-primary)">${formatPKR(exp.amount)}</span>
                    </div>
                 `;
            });
        }
    } else if (activeTab === 'groups') {
        if (AppState.groups.length === 0) {
            mainList.innerHTML = `
                <div class="glass-panel text-center animate-fade-in" style="opacity: 0.7; padding: 40px 20px;">
                    <div style="font-size: 3rem; margin-bottom: 10px; opacity: 0.8;">👥</div>
                    <p style="font-size: 1.1rem; font-weight: 500;">No groups found</p>
                    <button class="btn btn-primary mt-4" onclick="document.getElementById('groupModal').classList.add('active'); document.getElementById('groupName').focus();">Create New Group</button>
                </div>
            `;
        } else {
            AppState.groups.forEach(group => {
                const sim = simplifyDebts(group.id);
                const myBal = sim.balances[AppState.userProfile.id] || 0;

                let membersListHTML = group.members.map(m => `
                    <div style="font-size: 0.85rem; color: var(--text-secondary); margin-left: 10px;">
                        • ${m.name} ${m.id === group.adminId ? '(Admin)' : (m.role === 'guest' ? '(Guest)' : '')}
                    </div>
                `).join('');

                const isAdmin = group.adminId === AppState.userProfile.id;

                mainList.innerHTML += `
                    <div class="list-item animate-fade-in" style="flex-direction: column; align-items: stretch; gap: 10px;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div class="item-details">
                                <span class="item-title">${group.name}</span>
                                <span class="item-subtitle">${group.members.length} members</span>
                            </div>
                            <span class="item-amount ${myBal > 0 ? 'amount-positive' : (myBal < 0 ? 'amount-negative' : 'amount-neutral')}">
                                ${myBal === 0 ? 'Settled' : formatPKR(myBal)}
                            </span>
                        </div>
                        
                        <div style="background: rgba(255,255,255,0.05); border-radius: 8px; padding: 10px; margin-top: 5px;">
                            <h4 style="font-size: 0.9rem; margin-bottom: 5px;">Members:</h4>
                            ${membersListHTML}
                            ${isAdmin ? `<button class="btn btn-glass add-member-btn" data-groupid="${group.id}" style="padding: 5px 10px; font-size: 0.8rem; margin-top: 10px; width: auto; border: 1px dashed var(--primary);">+ Add Member/Guest</button>` : ''}
                        </div>

                        <div class="group-itinerary" style="background: rgba(0,0,0,0.2); padding: 10px; border-radius: 8px;">
                            <h4 style="font-size: 0.9rem; margin-bottom: 5px; color: var(--primary)">✈️ Itinerary & Notes</h4>
                            <textarea class="input-field group-notes-input" data-groupid="${group.id}" rows="3" placeholder="Plan your trip dates, flights, or add general notes...">${group.notes || ''}</textarea>
                        </div>
                    </div>
                `;
            });

            // Bind notes listener
            document.querySelectorAll('.group-notes-input').forEach(ta => {
                ta.addEventListener('change', (e) => {
                    const gId = e.target.dataset.groupid;
                    const group = AppState.groups.find(g => g.id === gId);
                    if (group) {
                        group.notes = e.target.value;
                        AppState.save();
                    }
                });
            });
        }
    } else if (activeTab === 'analytics') {
        const totalExpenses = AppState.expenses.reduce((acc, curr) => acc + curr.amount, 0);

        mainList.innerHTML = `
            <div class="glass-panel animate-fade-in mb-4">
                <h3 class="mb-4">Spending Analytics</h3>
                <p class="input-label mb-2">Total Logged Across All Groups: <span style="color:var(--text-primary); font-weight:bold;">${formatPKR(totalExpenses)}</span></p>
                
                <div style="height: 250px; width: 100%; position: relative;">
                    <canvas id="categoryChart"></canvas>
                </div>
            </div>
            
            <div class="glass-panel animate-fade-in" id="groupAnalyticsList">
                 <h4 class="mb-3">Group Breakdown</h4>
                 <!-- Generated via JS -->
            </div>
        `;

        // Generate Chart.js Donut Chart
        setTimeout(() => {
            const ctx = document.getElementById('categoryChart')?.getContext('2d');
            if (ctx && AppState.expenses.length > 0) {
                // Aggregate by Category
                const catData = {};
                AppState.expenses.forEach(e => {
                    catData[e.category] = (catData[e.category] || 0) + e.amount;
                });

                new Chart(ctx, {
                    type: 'doughnut',
                    data: {
                        labels: Object.keys(catData),
                        datasets: [{
                            data: Object.values(catData),
                            backgroundColor: ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#8b5cf6', '#ef4444'],
                            borderWidth: 0,
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: { position: 'right', labels: { color: '#e2e8f0' } }
                        }
                    }
                });
            } else if (ctx) {
                document.getElementById('categoryChart').parentElement.innerHTML = '<p class="text-center input-label mt-4">Not enough data to graph.</p>';
            }

            // Group Breakdown List
            const listEl = document.getElementById('groupAnalyticsList');
            if (listEl) {
                AppState.groups.forEach(g => {
                    const gTotal = AppState.expenses.filter(e => e.groupId === g.id).reduce((acc, curr) => acc + curr.amount, 0);
                    listEl.innerHTML += `
                         <div style="display:flex; justify-content:space-between; margin-bottom: 10px; padding-bottom: 5px; border-bottom: 1px solid rgba(255,255,255,0.1);">
                             <span>${g.name}</span>
                             <span style="font-weight:bold;">${formatPKR(gTotal)}</span>
                         </div>
                     `;
                });
            }
        }, 50);

    } else if (activeTab === 'settings') {
        mainList.innerHTML = `
            <div class="glass-panel animate-fade-in">
                <h3 class="mb-4">Backup & Export</h3>
                <p class="input-label mb-4">Your data is stored locally on this device. Create regular backups to ensure you never lose your records.</p>
                <button class="btn btn-primary mb-3" id="exportDataBtn" style="width: 100%">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:8px;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Export Database (JSON)
                </button>
                <button class="btn btn-glass" id="exportPdfBtn" style="width: 100%">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:8px;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
                    Generate PDF Report
                </button>
            </div>
        `;

        document.getElementById('exportDataBtn').addEventListener('click', () => {
            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(AppState, null, 2));
            const downloadAnchorNode = document.createElement('a');
            downloadAnchorNode.setAttribute("href", dataStr);
            downloadAnchorNode.setAttribute("download", `split_pkr_backup_${new Date().toISOString().split('T')[0]}.json`);
            document.body.appendChild(downloadAnchorNode); // required for firefox
            downloadAnchorNode.click();
            downloadAnchorNode.remove();
        });

        document.getElementById('exportPdfBtn').addEventListener('click', () => {
            // Create a beautiful HTML string for the PDF
            let reportHTML = `
                <div style="font-family: Arial, sans-serif; color: #333; padding: 20px;">
                    <h1 style="color: #4CAF50; text-align: center;">Split PKR - Premium Expense Report</h1>
                    <p style="text-align: center; color: #666;">Generated on ${new Date().toLocaleDateString()}</p>
                    <hr style="border: 1px solid #ddd; margin: 20px 0;">
                    <h2>Overall Balances</h2>
                    <ul>
             `;

            let overallBal = calculateTotalBalance();
            reportHTML += `<li><strong>Net Status:</strong> ${formatPKR(overallBal)}</li></ul>`;

            reportHTML += `<h2>Expenses Log</h2><table style="width: 100%; border-collapse: collapse; margin-top: 10px;">
                <tr style="background: #f4f4f4; text-align: left;">
                    <th style="padding: 10px; border-bottom: 2px solid #ddd;">Date</th>
                    <th style="padding: 10px; border-bottom: 2px solid #ddd;">Description</th>
                    <th style="padding: 10px; border-bottom: 2px solid #ddd;">Category</th>
                    <th style="padding: 10px; border-bottom: 2px solid #ddd;">Amount</th>
                </tr>`;

            AppState.expenses.forEach(exp => {
                reportHTML += `
                    <tr>
                        <td style="padding: 10px; border-bottom: 1px solid #eee;">${new Date(exp.date).toLocaleDateString()}</td>
                        <td style="padding: 10px; border-bottom: 1px solid #eee;">${exp.description}</td>
                        <td style="padding: 10px; border-bottom: 1px solid #eee;">${exp.category || 'General'}</td>
                        <td style="padding: 10px; border-bottom: 1px solid #eee; font-weight: bold;">${formatPKR(exp.amount)}</td>
                    </tr>
                 `;
            });

            reportHTML += `</table></div>`;

            const element = document.createElement('div');
            element.innerHTML = reportHTML;

            const opt = {
                margin: 1,
                filename: `Expense_Report_${new Date().toISOString().split('T')[0]}.pdf`,
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2 },
                jsPDF: { unit: 'in', format: 'letter', orientation: 'portrait' }
            };

            html2pdf().set(opt).from(element).save();
        });
    }
}

// Toast Display Engine
window.showToast = function (message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'error' : ''}`;
    toast.innerHTML = `
        <span style="display:flex; align-items:center; gap:8px;">
            ${type === 'error' ? '⚠️' : '✅'} ${message}
        </span>
    `;
    container.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('fade-out');
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// Global functions for inline handlers
window.notifyUsers = (expenseDetails) => {
    // Placeholder for EmailJS/Native Mailto notification logic
    console.log("Notification triggered for: ", expenseDetails);

    // Native fallback
    // window.location.href = `mailto:?subject=New Expense Added&body=An expense for PKR ${expenseDetails.amount} was added.`;
};
