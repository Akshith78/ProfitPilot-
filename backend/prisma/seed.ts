import "dotenv/config";
import { RoleName, OrderStatus, PaymentStatus, WorkspaceRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { getPrismaClient } from "../src/db";

const prisma = getPrismaClient();

async function main() {
  const workspace = await prisma.workspace.create({
    data: { name: "Northwind Demo Labs", currency: "USD", isDemo: true },
  });

  for (const name of Object.values(RoleName)) {
    await prisma.role.upsert({ where: { name }, update: {}, create: { name } });
  }

  await prisma.user.create({
    data: {
      email: "demo@profitpilot.ai",
      name: "Alex Morgan",
      passwordHash: await bcrypt.hash("Demo1234!", 12),
      memberships: {
        create: {
          workspaceId: workspace.id,
          role: WorkspaceRole.OWNER,
        },
      },
    },
  });

  const category = await prisma.category.create({ data: { name: "Software", workspaceId: workspace.id } });
  const supplier = await prisma.supplier.create({ data: { name: "Vertex Supply", workspaceId: workspace.id } });

  const products = [];
  for (let i = 1; i <= 20; i++) {
    const purchase = 40 + i * 7;
    const selling = purchase * 1.55;
    products.push(await prisma.product.create({
      data: {
        workspaceId: workspace.id,
        categoryId: category.id,
        supplierId: supplier.id,
        name: `ProfitPilot Product ${i}`,
        sku: `PP-${String(i).padStart(3, "0")}`,
        purchasePrice: purchase,
        sellingPrice: selling,
        stockQuantity: i % 6 === 0 ? 5 : 20 + i * 3,
        reorderLevel: 12,
      },
    }));
  }

  const employees = [];
  for (let i = 1; i <= 10; i++) {
    employees.push(await prisma.employee.create({
      data: {
        workspaceId: workspace.id,
        name: `Demo Employee ${i}`,
        email: `employee${i}@profitpilot.demo`,
        department: i <= 5 ? "Sales" : "Operations",
      },
    }));
  }

  const customers = [];
  for (let i = 1; i <= 30; i++) {
    customers.push(await prisma.customer.create({
      data: {
        workspaceId: workspace.id,
        name: `Demo Customer ${i}`,
        email: `customer${i}@example.demo`,
      },
    }));
  }

  for (let i = 1; i <= 100; i++) {
    const customer = customers[i % customers.length];
    const employee = employees[i % employees.length];
    const product = products[i % products.length];
    const quantity = 1 + (i % 4);
    const subtotal = Number(product.sellingPrice) * quantity;
    const discount = i % 11 === 0 ? subtotal * 0.05 : 0;
    const tax = (subtotal - discount) * 0.08;
    const total = subtotal - discount + tax;
    const refunded = i % 37 === 0;
    const status = refunded ? OrderStatus.REFUNDED : i % 19 === 0 ? OrderStatus.CANCELLED : OrderStatus.COMPLETED;
    const sale = await prisma.sale.create({
      data: {
        workspaceId: workspace.id,
        customerId: customer.id,
        employeeId: employee.id,
        transactionId: `DEMO-${String(i).padStart(4, "0")}`,
        status,
        paymentStatus: i % 17 === 0 ? PaymentStatus.OVERDUE : refunded ? PaymentStatus.REFUNDED : PaymentStatus.PAID,
        discount,
        tax,
        total,
        soldAt: new Date(2025, i % 12, 1 + (i % 27)),
        items: {
          create: [{
            workspaceId: workspace.id,
            productId: product.id,
            quantity,
            unitPrice: product.sellingPrice,
            discount,
            tax,
            total,
          }],
        },
      },
    });
    await prisma.payment.create({
      data: {
        workspaceId: workspace.id,
        saleId: sale.id,
        amount: refunded ? 0 : total,
        status: sale.paymentStatus,
        paidAt: refunded ? null : sale.soldAt,
      },
    });
  }

  const categories = ["Payroll", "Marketing", "Rent", "Operations", "Taxes"];
  for (let month = 0; month < 12; month++) {
    for (const expenseCategory of categories) {
      await prisma.expense.create({
        data: {
          workspaceId: workspace.id,
          category: expenseCategory,
          description: `Demo ${expenseCategory} expense`,
          amount: 2000 + month * 300 + categories.indexOf(expenseCategory) * 750,
          incurredAt: new Date(2025, month, 15),
        },
      });
    }
  }

  console.log("Demo data seeded:");
  console.log("20 products, 10 employees, 30 customers, 100 sales, 12 months of expenses");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => prisma.$disconnect());
