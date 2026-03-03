// Core App Logic for Groups & Expenses (Free Tier / No Backend)

export const AppState = {
    groups: JSON.parse(localStorage.getItem('split_pkr_groups')) || [],
    expenses: JSON.parse(localStorage.getItem('split_pkr_expenses')) || [],
    userProfile: JSON.parse(localStorage.getItem('split_pkr_user')) || { id: generateId(), name: 'Me' },

    save() {
        localStorage.setItem('split_pkr_groups', JSON.stringify(this.groups));
        localStorage.setItem('split_pkr_expenses', JSON.stringify(this.expenses));
        localStorage.setItem('split_pkr_user', JSON.stringify(this.userProfile));
    }
};

// Utils
export function generateId() {
    return Math.random().toString(36).substring(2, 9) + Date.now().toString(36);
}

export function formatPKR(amount) {
    return new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', minimumFractionDigits: 0 }).format(amount);
}

// Group Logic
export function createGroup(name, adminId) {
    const newGroup = {
        id: generateId(),
        name,
        currency: 'PKR',
        adminId: adminId,
        members: [{ id: adminId, name: AppState.userProfile.name, role: 'admin' }],
        createdAt: new Date().toISOString()
    };
    AppState.groups.push(newGroup);
    AppState.save();
    return newGroup;
}

export function addMember(groupId, memberName, email = null, role = 'member') {
    const group = AppState.groups.find(g => g.id === groupId);
    if (!group) return null;

    // Only Admin can add members (Client-side check)
    if (group.adminId !== AppState.userProfile.id) {
        throw new Error("Only the group admin can add new members.");
    }

    const newMember = { id: generateId(), name: memberName, email, role };
    group.members.push(newMember);
    AppState.save();
    return newMember;
}

// Expense Logic
export function addExpense(groupId, description, amount, paidByUserId, splitType = 'EQUAL', splitData = null, category = 'General', receiptBase64 = null) {
    const group = AppState.groups.find(g => g.id === groupId);
    if (!group) throw new Error("Group not found");

    // Role check: Only admin or the person who paid can add/edit expenses in this simple implementation
    // Though for general additions, usually members can add. Guests cannot.
    const addingMember = group.members.find(m => m.id === AppState.userProfile.id);
    if (!addingMember || addingMember.role === 'guest') {
        throw new Error("Guests cannot add expenses. Please ask a member or admin.");
    }

    const expense = {
        id: generateId(),
        groupId,
        description,
        amount: parseFloat(amount),
        currency: 'PKR',
        date: new Date().toISOString(),
        addedBy: AppState.userProfile.id,
        paidBy: paidByUserId,
        category,
        receiptURL: receiptBase64,
        splitType,
        splits: {} // { userId: amountOwed }
    };

    if (splitType === 'EQUAL') {
        const splitAmount = expense.amount / group.members.length;
        group.members.forEach(m => {
            expense.splits[m.id] = splitAmount;
        });
    } else if (splitType === 'EXACT' && splitData) {
        // splitData = { userId1: 500, userId2: 1000 ... }
        let total = 0;
        for (const [uid, amt] of Object.entries(splitData)) {
            expense.splits[uid] = parseFloat(amt);
            total += parseFloat(amt);
        }
        if (Math.abs(total - expense.amount) > 0.1) {
            throw new Error("Exact splits do not sum to total amount");
        }
    }

    AppState.expenses.push(expense);
    AppState.save();

    // Trigger notification if requested by the user's plan
    if (window.notifyUsers) {
        window.notifyUsers(expense);
    }

    return expense;
}

// Debt Simplification Algorithm
// Minimizes the number of transactions needed to settle all debts in a group
export function simplifyDebts(groupId) {
    const groupExpenses = AppState.expenses.filter(e => e.groupId === groupId);
    const balances = {}; // { userId: netBalance } positive means they are owed money, negative means they owe money

    // Calculate net balances
    groupExpenses.forEach(exp => {
        // Person who paid gets positive balance
        balances[exp.paidBy] = (balances[exp.paidBy] || 0) + exp.amount;

        // People who owe get negative balance
        for (const [userId, amountOwed] of Object.entries(exp.splits)) {
            balances[userId] = (balances[userId] || 0) - amountOwed;
        }
    });

    const debtors = [];
    const creditors = [];

    for (const [userId, balance] of Object.entries(balances)) {
        if (balance < -0.01) debtors.push({ userId, amount: Math.abs(balance) });
        else if (balance > 0.01) creditors.push({ userId, amount: balance });
    }

    // Sort by amount descending to settle biggest debts first (greedy approach)
    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const transactions = []; // { from: userId, to: userId, amount: number }

    let i = 0; // debtors index
    let j = 0; // creditors index

    while (i < debtors.length && j < creditors.length) {
        let debtor = debtors[i];
        let creditor = creditors[j];

        const amountToSettle = Math.min(debtor.amount, creditor.amount);

        transactions.push({
            from: debtor.userId,
            to: creditor.userId,
            amount: amountToSettle
        });

        debtor.amount -= amountToSettle;
        creditor.amount -= amountToSettle;

        if (debtor.amount < 0.01) i++;
        if (creditor.amount < 0.01) j++;
    }

export function deleteExpense(expenseId) {
    const expense = AppState.expenses.find(e => e.id === expenseId);
    if (!expense) throw new Error("Expense not found");

    const group = AppState.groups.find(g => g.id === expense.groupId);
    const currentUserRole = group.members.find(m => m.id === AppState.userProfile.id)?.role;

    // Only Admin or the person who added it can delete
    if (group.adminId !== AppState.userProfile.id && expense.addedBy !== AppState.userProfile.id) {
        throw new Error("You do not have permission to delete this expense.");
    }

    AppState.expenses = AppState.expenses.filter(e => e.id !== expenseId);
    AppState.save();
}

export function deleteGroup(groupId) {
    const group = AppState.groups.find(g => g.id === groupId);
    if (group.adminId !== AppState.userProfile.id) {
        throw new Error("Only the group admin can delete the group.");
    }
    AppState.groups = AppState.groups.filter(g => g.id !== groupId);
    AppState.expenses = AppState.expenses.filter(e => e.groupId !== groupId);
    AppState.save();
}

